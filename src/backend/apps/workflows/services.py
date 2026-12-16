import logging
import random
import re
from collections import Counter
from datetime import datetime
from decimal import Decimal
from statistics import mean

from django.db import IntegrityError, transaction
from django.db.models import Exists, OuterRef, Prefetch, Q
from django.utils import timezone
from pydantic_core import PydanticCustomError

from apps.agents import breaker
from apps.agents.catalog import PROVIDERS
from apps.agents.models import GenerationJob, WritingAgent
from apps.agents.schemas import _clean_cron
from apps.agents.scheduling import scheduled_next_run
from apps.agents.services import AVOID_TITLES_LIMIT, _resolve_category
from apps.agents.writer import MAX_SEARCHES
from apps.articles.models import Article, Category
from apps.credentials.services import get_api_key
from apps.dashboard.usage import WEB_SEARCH_USD, estimate_cost
from apps.notifications.services import resolve
from apps.personas.models import Persona
from apps.personas.services import compatible_personas, validate_persona
from apps.workflows import catalog
from apps.workflows.models import StepKind, Workflow, WorkflowRun, WorkflowStep, WorkflowStepRun
from apps.workflows.transitions import validate_transitions
from core.exceptions import Conflict, InvalidData, NotFound, ServiceError
from core.permissions import ensure_staff

logger = logging.getLogger(__name__)
Status = GenerationJob.Status
Trigger = GenerationJob.Trigger
STEP_KEY = re.compile(r"[a-z][a-z0-9_]{0,39}")


def _workflows():
    return Workflow.objects.select_related("category", "created_by", "persona", "persona_category").prefetch_related(
        Prefetch("steps", queryset=WorkflowStep.objects.select_related("agent")),
        Prefetch("runs", queryset=_runs()[:1], to_attr="latest_runs"),
    )


def _runs():
    return WorkflowRun.objects.select_related("workflow", "article", "target_article")


def list_workflows_service(user):
    ensure_staff(user)
    return _workflows()


def get_workflow_service(user, workflow_id):
    ensure_staff(user)
    workflow = _workflows().filter(pk=workflow_id).first()
    if workflow is None:
        raise NotFound("workflow not found", code="workflow_not_found")
    return workflow


def _locked_workflow(user, workflow_id):
    ensure_staff(user)
    workflow = Workflow.objects.select_for_update().filter(pk=workflow_id).first()
    if workflow is None:
        raise NotFound("workflow not found", code="workflow_not_found")
    return workflow


def step_problems(steps):
    """Problemas de agente em passos (dicts com key, kind e agent_id); mesmo formato do `problems` do workflow."""
    problems = [
        {"code": "step_agent_required", "step_key": step["key"], "message": "A etapa precisa de um agente."}
        for step in steps
        if catalog.KINDS[step["kind"]][1] and step["agent_id"] is None
    ]
    problems.extend(
        {"code": "step_agent_not_allowed", "step_key": step["key"],
         "message": "A etapa de aprovação não usa um agente."}
        for step in steps
        if step["kind"] == StepKind.APPROVAL and step["agent_id"] is not None
    )
    return problems


def workflow_problems(workflow):
    return step_problems(
        [{"key": step.key, "kind": step.kind, "agent_id": step.agent_id} for step in workflow.steps.all()]
    )


def _valid_config(value, spec):
    if spec in catalog.AGENT_FIELDS and value in (None, ""):
        return True
    if spec["type"] == "int":
        if value is None:
            return spec.get("nullable", False)
        return type(value) is int and spec["min"] <= value <= spec["max"]
    if spec["type"] == "enum":
        return value in spec["options"]
    return isinstance(value, str) and (spec["name"] != "model" or bool(value.strip()))


def _validate_steps(steps, *, check_agents=True):
    if not 1 <= len(steps) <= 12:
        raise InvalidData("workflow requires between 1 and 12 steps", code="workflow_needs_steps", field="steps")
    keys = set()
    for index, step in enumerate(steps):
        key = step["key"]
        field = f"steps.{index}.key"
        if not STEP_KEY.fullmatch(key):
            raise InvalidData("invalid step key", code="step_key_invalid", field=field)
        if key in keys:
            raise InvalidData("duplicate step key", code="step_key_duplicate", field=field)
        keys.add(key)

    agents = (
        WritingAgent.objects.in_bulk({step["agent_id"] for step in steps if step["agent_id"] is not None})
        if check_agents else {}
    )
    for index, step in enumerate(steps):
        _, needs_agent, _, fields, _ = catalog.KINDS[step["kind"]]
        agent_id = step["agent_id"]
        prefix = f"steps.{index}"
        if check_agents and step["kind"] == StepKind.APPROVAL and agent_id is not None:
            raise InvalidData(
                "approval steps do not use an agent", code="step_agent_not_allowed", field=f"{prefix}.agent_id"
            )
        if check_agents and agent_id is None and needs_agent:
            raise InvalidData("a writing agent is required", code="step_agent_required", field=f"{prefix}.agent_id")
        if check_agents and agent_id is not None and agent_id not in agents:
            raise InvalidData("writing agent does not exist", code="step_agent_not_found", field=f"{prefix}.agent_id")
        config = step["config"]
        specs = {item["name"]: item for item in [*fields, catalog.MAX_VISITS]}
        if not isinstance(config, dict) or any(
            key not in specs or not _valid_config(value, specs[key]) for key, value in config.items()
        ):
            raise InvalidData("invalid step config", code="invalid_step_config", field=f"{prefix}.config")
        if check_agents and needs_agent and (model := config.get("model")):
            if model not in PROVIDERS[agents[agent_id].provider]["models"]:
                raise ServiceError(
                    "O modelo escolhido não está disponível para o provedor do agente.",
                    code="invalid_step_model", field=f"{prefix}.config.model",
                )
        validate_transitions(step["transitions"], keys, f"{prefix}.transitions")


def _save_workflow(workflow, data):
    steps = data.pop("steps", None)
    if steps is not None:
        _validate_steps(steps)
    if "category_id" in data:
        workflow.category = _resolve_category(data.pop("category_id"))
    if "cron_expression" in data:
        try:
            data["cron_expression"] = _clean_cron(data["cron_expression"])
        except PydanticCustomError as exc:
            raise InvalidData(str(exc), code=exc.type, field="cron_expression") from exc
    for field, value in data.items():
        setattr(workflow, field, value)
    if workflow.persona_mode == Workflow.PersonaMode.FIXED:
        validate_persona(workflow.persona_id, workflow.category_id)
    else:
        workflow.persona = None
    if workflow.persona_mode == Workflow.PersonaMode.RANDOM:
        if workflow.persona_category_id is None and workflow.category_id is None:
            raise InvalidData("random persona needs a category", code="category_required", field="persona_category_id")
        if workflow.persona_category_id is not None and not Category.objects.filter(pk=workflow.persona_category_id).exists():
            raise InvalidData("category does not exist", code="category_not_found", field="persona_category_id")
    else:
        workflow.persona_category = None
    if workflow.cron_expression and not workflow.topics and workflow.mode == Workflow.Mode.NEW:
        raise InvalidData("recurring workflows need at least one topic",
                          code="recurring_needs_topics", field="cron_expression")
    if {"cron_expression", "is_active"} & data.keys():
        workflow.next_run_at = scheduled_next_run(workflow)
    try:
        with transaction.atomic():
            workflow.save()
    except IntegrityError as exc:
        if getattr(getattr(exc.__cause__, "diag", None), "constraint_name", None) == "unique_workflow_name_ci":
            raise InvalidData("workflow with this name already exists", code="name_conflict", field="name") from exc
        raise
    if steps is not None:
        workflow.steps.all().delete()
        WorkflowStep.objects.bulk_create(
            WorkflowStep(workflow=workflow, position=index, **step) for index, step in enumerate(steps)
        )
    return _workflows().get(pk=workflow.pk)


@transaction.atomic
def create_workflow_service(user, **data):
    ensure_staff(user)
    return _save_workflow(Workflow(created_by=user), data)


@transaction.atomic
def resume_workflow_service(user, workflow_id):
    breaker.resume(_locked_workflow(user, workflow_id))
    return get_workflow_service(user, workflow_id)


@transaction.atomic
def update_workflow_service(user, workflow_id, **data):
    return _save_workflow(_locked_workflow(user, workflow_id), data)


@transaction.atomic
def delete_workflow_service(user, workflow_id):
    _locked_workflow(user, workflow_id).delete()


def list_step_kinds_service(user):
    ensure_staff(user)
    return catalog.step_kinds()


def list_templates_service(user):
    ensure_staff(user)
    return catalog.templates()


def _snapshot_step(step):
    agent = step.agent
    return {
        "id": step.pk, "key": step.key, "name": step.name, "kind": step.kind, "agent_id": step.agent_id,
        "agent": {"id": agent.pk, "name": agent.name, "provider": agent.provider, "model": agent.model} if agent else None,
        "instructions": step.instructions, "config": step.config, "transitions": step.transitions,
        "position": step.position,
    }


def _choose_topic(workflow):
    if not workflow.topics:
        return ""
    titles = Article.objects.all()
    if workflow.category_id:
        titles = titles.filter(category_id=workflow.category_id)
    recent_titles = [
        title.casefold() for title in titles.order_by("-created_at").values_list("title", flat=True)[:AVOID_TITLES_LIMIT]
    ]
    recent_topics = list(workflow.runs.exclude(topic="").values_list("topic", flat=True)[:AVOID_TITLES_LIMIT])
    candidates = [
        topic for topic in workflow.topics if topic not in recent_topics
        and not any(topic.casefold() in title for title in recent_titles)
    ]
    return random.choice(candidates or workflow.topics)[:300]


def enqueue_run(workflow, *, trigger, scheduled_for, topic="", user=None, article_id=None):
    from apps.workflows.refresh import pick_refresh_target

    steps = [_snapshot_step(step) for step in workflow.steps.select_related("agent")]
    _validate_steps(steps)
    fields = {
        "workflow": workflow, "trigger": trigger, "scheduled_for": scheduled_for, "created_by": user,
        "workflow_steps": steps, "context": {"visits": {}},
        "workflow_defaults": {
            "category_id": workflow.category_id, "default_tags": workflow.default_tags,
            "persona_mode": workflow.persona_mode, "persona_id": workflow.persona_id,
            "persona_category_id": workflow.persona_category_id,
        },
    }
    if workflow.mode == Workflow.Mode.REFRESH:
        picked = pick_refresh_target(article_id)
        if picked is None:
            now = timezone.now()
            breaker.record_success(Workflow, workflow.pk)
            return WorkflowRun.objects.create(
                **fields, topic=topic, status=Status.SUCCEEDED, outcome=WorkflowRun.Outcome.NOTHING_TO_REFRESH,
                started_at=now, finished_at=now,
            )
        article, context = picked
        fields["context"] = {"visits": {}, "persona_id": article.persona_id, **context}
        return WorkflowRun.objects.create(
            **fields, topic=topic or article.title, current_step=steps[0]["key"], target_article=article,
        )
    return WorkflowRun.objects.create(
        **fields, topic=topic or _choose_topic(workflow), current_step=steps[0]["key"],
    )


@transaction.atomic
def create_run_service(user, workflow_id, topic="", scheduled_for: datetime | None = None, article_id=None):
    workflow = _locked_workflow(user, workflow_id)
    if not workflow.is_active:
        raise InvalidData("workflow is inactive", code="workflow_inactive")
    if article_id is not None and workflow.mode != Workflow.Mode.REFRESH:
        raise InvalidData(
            "article_id only applies to refresh workflows", code="article_not_refreshable", field="article_id"
        )
    return enqueue_run(
        workflow, trigger=Trigger.SCHEDULED if scheduled_for else Trigger.MANUAL,
        topic=topic, scheduled_for=scheduled_for or timezone.now(), user=user, article_id=article_id,
    )


def list_runs_service(user, workflow_id=None, status=None):
    ensure_staff(user)
    runs = _runs()
    if workflow_id is not None:
        runs = runs.filter(workflow_id=workflow_id)
    if status is not None:
        runs = runs.filter(status=status)
    return runs


def get_run_service(user, run_id, *, lock=False):
    ensure_staff(user)
    runs = WorkflowRun.objects.select_for_update() if lock else _runs().prefetch_related("steps")
    run = runs.filter(pk=run_id).first()
    if run is None:
        raise NotFound("workflow run not found", code="workflow_run_not_found")
    return run


@transaction.atomic
def cancel_run_service(user, run_id):
    run = get_run_service(user, run_id, lock=True)
    if run.status not in {Status.PENDING, Status.RUNNING}:
        raise Conflict("only pending or running runs can be cancelled", code="run_not_cancellable")
    now = timezone.now()
    run.steps.filter(status="running").update(status="skipped", finished_at=now, summary="Execução cancelada")
    run.status = Status.CANCELLED
    run.step_started_at = None
    run.finished_at = now
    run.save(update_fields=["status", "finished_at", "step_started_at"])
    return run


@transaction.atomic
def retry_run_service(user, run_id):
    run = get_run_service(user, run_id, lock=True)
    if run.status not in {Status.FAILED, Status.CANCELLED}:
        raise Conflict("only failed or cancelled runs can be retried", code="run_not_retryable")
    run.status = Status.PENDING
    run.finished_at = run.retry_at = None
    run.attempts = 0
    run.error = run.error_code = ""
    run.save(update_fields=["status", "finished_at", "retry_at", "attempts", "error", "error_code"])
    return run


def choose_run_persona(run):
    defaults = run.workflow_defaults
    mode = defaults.get("persona_mode", Workflow.PersonaMode.NONE)
    if mode == Workflow.PersonaMode.NONE:
        return None
    if mode == Workflow.PersonaMode.FIXED:
        persona_id = defaults["persona_id"]
        if persona_id and compatible_personas(run_category_id(run)).filter(pk=persona_id).exists():
            return persona_id
    else:
        category_id = defaults["persona_category_id"] or defaults["category_id"]
        if category_id:
            candidates = list(Persona.objects.filter(is_active=True, categories=category_id).values_list("pk", flat=True))
            if candidates:
                return random.choice(candidates)
    logger.warning("workflow run %s has no eligible %s persona", run.pk, mode)
    return None


def run_category_id(run):
    category_id = run.workflow_defaults["category_id"]
    return category_id if Category.objects.filter(pk=category_id).exists() else None


# ---------- Simulação ----------


_DEFAULT_TOKENS = {
    StepKind.RESEARCH: (8_000, 4_000),
    StepKind.DRAFT: (16_000, 9_000),
    StepKind.REWRITE: (18_000, 7_000),
    StepKind.REVIEW: (16_000, 5_000),
    StepKind.IMAGE: (100, 1_500),
}


def _token_average(kind, web):
    history = WorkflowStepRun.objects.filter(kind=kind, status=WorkflowStepRun.Status.SUCCEEDED)
    if kind == StepKind.RESEARCH:
        # Older attempts lack the search flag. Match the workflow step by key for those records.
        legacy = WorkflowStep.objects.filter(
            workflow_id=OuterRef("run__workflow_id"), key=OuterRef("step_key"), agent__use_web_search=web,
        )
        history = history.filter(Q(output__use_web_search=web) | (Q(output__use_web_search__isnull=True) & Exists(legacy)))
    rows = list(history.order_by("-finished_at", "-pk").values_list("input_tokens", "output_tokens")[:20])
    if not rows:
        inputs, outputs = (120_000, 12_000) if web else _DEFAULT_TOKENS[kind]
        return inputs, outputs, 0
    inputs, outputs = zip(*rows)
    return round(mean(inputs)), round(mean(outputs)), len(rows)


def _estimate_visits(steps, mode):
    from apps.workflows.schemas import SimulationScenario
    from apps.workflows.simulation import DEFAULT_MAX_VISITS, simulate

    high = simulate(steps, mode, SimulationScenario(review_scores=[100]))
    if not high["path"]:
        problem = high["problems"][0]
        raise InvalidData(problem["message"], code=problem["code"], field="steps")
    # Allow the first review plus one review per rewrite, respecting explicit review limits.
    rewrites = sum(
        step["config"].get("max_visits", DEFAULT_MAX_VISITS) for step in steps if step["kind"] == StepKind.REWRITE
    )
    low = simulate(
        steps, mode, SimulationScenario(review_scores=[0]), default_review_visits=max(DEFAULT_MAX_VISITS, rewrites + 1),
    )
    return [Counter(item["step_key"] for item in result["path"]) for result in (high, low)]


def estimate_workflow_service(user, steps, mode):
    ensure_staff(user)
    minimum, maximum = _estimate_visits(steps, mode)
    agents = WritingAgent.objects.in_bulk({step["agent_id"] for step in steps if step.get("agent_id")})
    averages, estimates, notes = {}, [], []
    total_min = total_max = Decimal(0)
    for step in steps:
        kind, key, config = step["kind"], step["key"], step["config"]
        agent = agents.get(step.get("agent_id")) if catalog.KINDS[kind][1] else None
        web = bool(kind == StepKind.RESEARCH and agent and agent.use_web_search)
        model = config.get("model") or (agent.model if agent else None)
        effort = config.get("effort") or (agent.effort if agent else None)
        if kind == StepKind.IMAGE:
            model = config.get("model", "gpt-image-2.5-flare")
        inputs = outputs = samples = 0
        cost = Decimal(0)
        if kind in _DEFAULT_TOKENS:
            if (kind, web) not in averages:
                averages[kind, web] = _token_average(kind, web)
            inputs, outputs, samples = averages[kind, web]
            cost = estimate_cost(model, inputs, outputs, image=kind == StepKind.IMAGE) if model else None
            if web:
                searches = MAX_SEARCHES * WEB_SEARCH_USD
                price = f"{searches:.2f}".replace(".", ",")
                notes.append(f"A pesquisa inclui até {MAX_SEARCHES} buscas na web (US$ {price}).")
                if cost is not None:
                    cost += searches
            if cost is None:
                notes.append(f"Sem preço disponível para o modelo {model or 'não definido'} na etapa «{step['name']}».")
        if cost is not None:
            total_min += cost * minimum[key]
            total_max += cost * maximum[key]
        estimates.append({
            "key": key, "kind": kind, "model": model, "effort": effort,
            "input_tokens": inputs, "output_tokens": outputs, "usd": f"{cost:.2f}" if cost is not None else None,
            "basis": "history" if samples else "default", "samples": samples,
            "repeats": {"min": minimum[key], "max": maximum[key]},
        })
    return {
        "steps": estimates, "total_min_usd": f"{total_min:.2f}", "total_max_usd": f"{total_max:.2f}",
        "notes": list(dict.fromkeys(notes)),
    }


def recorded_cost(record):
    if not (record.input_tokens or record.output_tokens):
        return None
    cost = estimate_cost(
        record.model_used, record.input_tokens, record.output_tokens, image=getattr(record, "kind", None) == StepKind.IMAGE,
    )
    return format(cost, "f") if cost is not None else None


def run_cost(steps):
    costs = [Decimal(cost) for step in steps if (cost := recorded_cost(step)) is not None]
    return format(sum(costs), "f") if costs else None


def simulate_workflow_service(user, steps, mode, scenario):
    from apps.workflows.simulation import simulate

    ensure_staff(user)
    return simulate(steps, mode, scenario)


def simulate_saved_workflow_service(user, workflow_id, scenario):
    from apps.workflows.simulation import simulate

    workflow = get_workflow_service(user, workflow_id)
    steps = [_snapshot_step(step) for step in workflow.steps.all()]
    return simulate(steps, workflow.mode, scenario)


# ---------- Aprovação manual ----------


def cover_api_key():
    message = "Configure uma chave válida da OpenAI para gerar a capa."
    try:
        key = get_api_key("openai")
    except InvalidData as exc:
        raise ServiceError(message, code=exc.code) from exc
    if not key.strip():
        raise ServiceError(message, code="credential_missing")
    return key


@transaction.atomic
def regenerate_cover_service(user, run_id, prompt=""):
    run = get_run_service(user, run_id, lock=True)
    if run.status != Status.WAITING:
        raise Conflict("A execução não está aguardando revisão", code="run_not_waiting")
    if (run.context.get("cover_job") or {}).get("status") in {"pending", "running"}:
        raise Conflict("A geração da capa já está em andamento", code="cover_job_active")
    cover_api_key()
    run.context["cover_job"] = {
        "status": "pending", "prompt": prompt.strip(), "error": "",
        "requested_at": timezone.now().isoformat(), "finished_at": None,
    }
    run.save(update_fields=["context"])
    return run


_KEEP = object()


@transaction.atomic
def decide_approval_service(user, run_id, action, comment="", article=None, persona_id=_KEEP):
    from apps.agents.seo import normalize_generated_article
    from apps.agents.writer import GeneratedArticle
    from apps.workflows.worker import apply_approval_decision

    ensure_staff(user)
    run = WorkflowRun.objects.select_for_update().filter(pk=run_id).first()
    if run is None:
        raise NotFound("workflow run not found", code="workflow_run_not_found")
    if run.status != Status.WAITING:
        raise Conflict("run is not waiting for approval", code="run_not_waiting")
    attempt = (
        run.steps.select_for_update()
        .filter(status=WorkflowStepRun.Status.WAITING, kind=StepKind.APPROVAL)
        .order_by("-pk")
        .first()
    )
    step = next((item for item in run.workflow_steps if item["key"] == run.current_step), None)
    if attempt is None or step is None or step["kind"] != StepKind.APPROVAL:
        raise Conflict("run is not waiting for approval", code="run_not_waiting")

    comment = (comment or "").strip()
    if action == "changes" and not comment:
        raise InvalidData("comment is required when requesting changes", code="comment_required", field="comment")

    if article is not None:
        payload = article.model_dump() if hasattr(article, "model_dump") else dict(article)
        generated = normalize_generated_article(GeneratedArticle.model_validate(payload), orient_diagrams=False)
        if generated.model_dump() != run.context.get("article"):
            run.context["approval_editor_id"] = user.pk
            run.context["article"] = generated.model_dump()

    if persona_id is not _KEEP and action != "reject":
        if persona_id is not None:
            validate_persona(persona_id, run_category_id(run))
        run.context["persona_id"] = persona_id

    now = timezone.now()
    decision = action
    decided_by = user.name or user.email
    apply_approval_decision(
        run, step, attempt, now, action=action, decision=decision, decided_by=decided_by, comment=comment,
    )
    return get_run_service(user, run_id)


# ---------- Fila de revisão ----------


def _review_ref(context):
    last_review = (context or {}).get("last_review")
    if not isinstance(last_review, dict):
        return None
    issues = last_review.get("issues")
    if not isinstance(issues, list):
        issues = [] if issues is None else [str(issues)]
    penalties = last_review.get("penalties")
    claims = last_review.get("unsupported_claims")
    return {
        "score": last_review.get("score"), "issues": issues, "llm_score": last_review.get("llm_score"),
        "penalties": {key: value for key, value in penalties.items() if value} if isinstance(penalties, dict) else {},
        "unsupported_claims": [str(claim) for claim in claims] if isinstance(claims, list) else [],
    }


def _waiting_until(output):
    raw = (output or {}).get("waiting_until")
    if not raw:
        return None
    if isinstance(raw, datetime):
        value = raw
    else:
        try:
            value = datetime.fromisoformat(str(raw))
        except ValueError:
            return None
    if timezone.is_naive(value):
        value = timezone.make_aware(value)
    return value


def _counts(waiting_runs, review_articles, pending_refreshes=0):
    return {
        "waiting_runs": waiting_runs, "review_articles": review_articles, "pending_refreshes": pending_refreshes,
        "total": waiting_runs + review_articles + pending_refreshes,
    }


def _pending_refresh_runs():
    """Runs de atualização que terminaram sem publicar: o texto novo espera o admin aplicar ou descartar."""
    return WorkflowRun.objects.filter(
        status=Status.SUCCEEDED, outcome=WorkflowRun.Outcome.REVIEW, target_article__isnull=False,
        context__pending_refresh=True,
    )


def review_queue_counts_service(user):
    ensure_staff(user)
    waiting_runs = WorkflowRun.objects.filter(status=Status.WAITING).count()
    review_articles = Article.objects.filter(status=Article.Status.REVIEW).count()
    return _counts(waiting_runs, review_articles, _pending_refresh_runs().count())


def review_queue_service(user):
    ensure_staff(user)
    runs = list(
        WorkflowRun.objects.select_related("workflow").filter(status=Status.WAITING).order_by("created_at", "pk")
    )
    waiting_steps = {}
    for step_run in (
        WorkflowStepRun.objects.filter(run__status=Status.WAITING, status=WorkflowStepRun.Status.WAITING)
        .order_by("started_at", "pk")
    ):
        waiting_steps[step_run.run_id] = step_run

    waiting_runs = []
    for run in runs:
        attempt = waiting_steps.get(run.pk)
        snapshot = next((item for item in run.workflow_steps if item["key"] == run.current_step), None)
        step_key = attempt.step_key if attempt else (run.current_step or "")
        step_name = attempt.step_name if attempt else (snapshot["name"] if snapshot else "")
        waiting_since = (
            attempt.started_at if attempt else (run.step_started_at or run.started_at or run.created_at)
        )
        article = run.context.get("article") or {}
        review = _review_ref(run.context) or {"score": None, "issues": []}
        waiting_runs.append({
            "run_id": run.pk,
            "workflow": {"id": run.workflow_id, "name": run.workflow.name},
            "step": {"key": step_key, "name": step_name},
            "article": {
                "title": str(article.get("title") or ""),
                "excerpt": str(article.get("excerpt") or ""),
                "word_count": len(str(article.get("content") or "").split()),
            },
            "last_review": review,
            "waiting_since": waiting_since,
            "waiting_until": _waiting_until(attempt.output) if attempt else None,
        })
    waiting_runs.sort(key=lambda item: (item["waiting_since"], item["run_id"]))

    articles = list(
        Article.objects.filter(status=Article.Status.REVIEW)
        .select_related("agent")
        .order_by("created_at", "pk")
    )
    article_ids = [article.pk for article in articles]
    linked_runs = {}
    for run in WorkflowRun.objects.filter(article_id__in=article_ids).order_by("pk"):
        linked_runs[run.article_id] = run

    review_articles = []
    for article in articles:
        agent = article.agent
        run = linked_runs.get(article.pk)
        review_articles.append({
            "id": article.pk,
            "slug": article.slug,
            "title": article.title,
            "excerpt": article.excerpt,
            "origin": article.origin,
            "agent": {"id": agent.pk, "name": agent.name} if agent else None,
            "workflow_run_id": run.pk if run else None,
            "last_review": _review_ref(run.context) if run else None,
            "updated_at": article.updated_at,
        })

    pending_refreshes = []
    for run in _pending_refresh_runs().select_related("workflow", "target_article").order_by("finished_at", "pk"):
        article = run.context.get("article") or {}
        refresh = run.context.get("refresh") or {}
        review = _review_ref(run.context) or {"score": None, "issues": []}
        pending_refreshes.append({
            "run_id": run.pk,
            "workflow": {"id": run.workflow_id, "name": run.workflow.name},
            "target_article": {
                "id": run.target_article.pk, "slug": run.target_article.slug, "title": run.target_article.title,
                "status": run.target_article.status,
            },
            "reason": refresh.get("reason"),
            "metrics": refresh.get("metrics"),
            "article": {
                "title": str(article.get("title") or ""),
                "excerpt": str(article.get("excerpt") or ""),
                "word_count": len(str(article.get("content") or "").split()),
            },
            "last_review": review,
            "finished_at": run.finished_at,
        })

    return {
        "waiting_runs": waiting_runs,
        "review_articles": review_articles,
        "pending_refreshes": pending_refreshes,
        "counts": _counts(len(waiting_runs), len(review_articles), len(pending_refreshes)),
    }


def _pending_refresh_run(user, run_id):
    run = get_run_service(user, run_id, lock=True)
    if run.status != Status.SUCCEEDED or run.target_article_id is None or not run.context.get("pending_refresh"):
        raise Conflict("run has no pending refresh", code="run_not_pending_refresh")
    return run


@transaction.atomic
def apply_refresh_service(user, run_id):
    from apps.workflows.refresh import apply_refresh

    run = _pending_refresh_run(user, run_id)
    resolve(f"refresh:{run.pk}")
    run.article = apply_refresh(run, user=user)
    run.outcome = WorkflowRun.Outcome.PUBLISHED
    run.save(update_fields=["article", "outcome", "context"])
    return get_run_service(user, run_id)


@transaction.atomic
def discard_refresh_service(user, run_id):
    run = _pending_refresh_run(user, run_id)
    resolve(f"refresh:{run.pk}")
    run.context["pending_refresh"] = False
    run.outcome = None
    run.save(update_fields=["outcome", "context"])
    return get_run_service(user, run_id)
