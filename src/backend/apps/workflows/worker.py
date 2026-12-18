import logging
from datetime import UTC, datetime, timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.agents import breaker
from apps.agents.experience import experience_material
from apps.agents.models import WritingAgent
from apps.agents.scheduling import next_run
from apps.agents.services import AVOID_TITLES_LIMIT, generated_article_author
from apps.agents.sources import context_article, filter_sources, find_blocked_mentions, normalize_sources, source_policy
from apps.agents.seo import normalize_generated_article
from apps.agents.slop import detect_slop, slop_penalty
from apps.agents.writer import GeneratedArticle, NoCreditError, WriterError
from apps.articles.embeddings import find_duplicate_article
from apps.articles.models import Article
from apps.articles.schemas import ArticleIn
from apps.articles.services import create_article_service, internal_link_candidates
from apps.articles.versions import record_version
from apps.credentials.services import get_api_key
from apps.media.services import store_media
from apps.notifications.services import notify, resolve
from apps.personas.models import Persona
from apps.search_console.analytics import topic_opportunities
from apps.workflows.catalog import KINDS
from apps.workflows.models import StepKind, Workflow, WorkflowRun, WorkflowStepRun
from apps.workflows.refresh import apply_refresh
from apps.workflows.runner import StepRequest, StepResult, StepRunner, generate_image, get_runner
from apps.workflows.services import Status, Trigger, choose_run_persona, cover_api_key, enqueue_run, run_category_id
from apps.workflows.transitions import advance
from core.exceptions import InvalidData, ServiceError
from core.text import make_excerpt

logger = logging.getLogger(__name__)
MAX_ATTEMPTS = 3
REVIEW_ENDED = "A execução não está mais aguardando revisão"


@transaction.atomic
def enqueue_recurring_runs(now=None):
    now = now or timezone.now()
    created = 0
    workflows = Workflow.objects.select_for_update(skip_locked=True).filter(
        is_active=True, paused_at__isnull=True, next_run_at__lte=now,
    ).exclude(cron_expression="")
    for workflow in workflows:
        try:
            enqueue_run(workflow, trigger=Trigger.RECURRING, scheduled_for=workflow.next_run_at)
            created += 1
        except InvalidData as exc:
            logger.warning("workflow %s could not be scheduled: %s", workflow.pk, exc.code)
        workflow.next_run_at = next_run(workflow.cron_expression, after=now)
        workflow.save(update_fields=["next_run_at"])
    return created


def _fail_step(run, attempt, message, code, now, *, retryable=False):
    attempt.status = WorkflowStepRun.Status.FAILED
    attempt.error = message[:5000]
    attempt.summary = "A etapa falhou"
    attempt.finished_at = now
    attempt.save(update_fields=["status", "error", "summary", "finished_at"])
    run.step_started_at = None
    run.error = attempt.error
    run.error_code = code
    if retryable and run.attempts < MAX_ATTEMPTS:
        run.status = Status.PENDING
        run.retry_at = now + timedelta(minutes=2**run.attempts)
    else:
        run.status = Status.FAILED
        breaker.record_failure(Workflow, run.workflow_id, code, link=f"/admin/fluxos/execucoes/{run.pk}")
        run.finished_at = now
    run.save(update_fields=["error", "error_code", "status", "retry_at", "finished_at", "step_started_at"])


@transaction.atomic
def recover_stale_runs(now=None):
    now = now or timezone.now()
    cutoff = now - timedelta(minutes=settings.AGENTS_JOB_STALE_MINUTES)
    runs = WorkflowRun.objects.select_for_update(skip_locked=True).filter(
        status=Status.RUNNING, step_started_at__lt=cutoff,
    )
    recovered = 0
    for run in runs:
        attempt = run.steps.get(status=WorkflowStepRun.Status.RUNNING)
        _fail_step(run, attempt, "worker stopped while the step was running", "worker_stopped", now, retryable=True)
        if run.status == Status.PENDING:
            run.retry_at = now
            run.save(update_fields=["retry_at"])
        recovered += 1
    covers = WorkflowRun.objects.select_for_update(skip_locked=True).filter(context__cover_job__status="running")
    for run in covers:
        job = run.context["cover_job"]
        started_at = job.get("started_at") or job["requested_at"]
        if started_at and datetime.fromisoformat(started_at) >= now - timedelta(minutes=10):
            continue
        _finish_cover_job(job, now, "O tempo de geração da capa expirou")
        run.save(update_fields=["context"])
        recovered += 1
    return recovered


def _iso(value):
    return value.astimezone(UTC).isoformat() if value is not None else None


def _parse_waiting_until(output):
    raw = (output or {}).get("waiting_until")
    if not raw:
        return None
    if isinstance(raw, datetime):
        return raw
    try:
        value = datetime.fromisoformat(str(raw))
    except ValueError:
        return None
    if timezone.is_naive(value):
        value = timezone.make_aware(value)
    return value


def _enter_waiting(run, step, attempt, now):
    timeout_hours = step["config"].get("timeout_hours")
    waiting_until = now + timedelta(hours=timeout_hours) if timeout_hours is not None else None
    attempt.status = WorkflowStepRun.Status.WAITING
    attempt.output = {**(attempt.output or {}), "waiting_until": _iso(waiting_until)}
    attempt.summary = "Aguardando aprovação"
    attempt.save(update_fields=["status", "output", "summary"])
    notify(
        "approval_waiting", "Aprovação pendente", f"O fluxo {run.workflow.name} aguarda sua decisão.",
        f"/admin/fluxos/execucoes/{run.pk}", level="info", dedupe_key=f"approval:{run.pk}",
    )
    run.status = Status.WAITING
    run.current_step = step["key"]
    run.step_started_at = None
    run.retry_at = None
    run.attempts = 0
    run.save(update_fields=["status", "current_step", "step_started_at", "retry_at", "attempts"])


def apply_approval_decision(run, step, attempt, now, *, action, decision, decided_by, comment):
    resolve(f"approval:{run.pk}")
    context = run.context
    job = context.get("cover_job")
    if job and job["status"] in {"pending", "running"}:
        _finish_cover_job(job, now, REVIEW_ENDED)
    context.setdefault("visits", {})
    context["visits"][step["key"]] = attempt.iteration
    output = {
        **(attempt.output or {}),
        "decided_by": decided_by,
        "decided_at": _iso(now),
        "decision": decision,
        "comment": comment,
    }
    summaries = {
        "approve": "Aprovado",
        "changes": "Ajustes solicitados",
        "reject": "Rejeitado",
        "timeout_approve": "Aprovado por prazo",
        "timeout_review": "Prazo expirado: enviado para revisão",
    }
    summary = summaries[action]

    if action in {"reject", "timeout_review"}:
        saved_status = "draft" if action == "reject" else "review"
        if run.article_id is None:
            _finish_unpublished(run, saved_status)
        else:
            article = Article.objects.filter(pk=run.article_id).first()
            if article is not None:
                article.status = saved_status
                if saved_status != "published":
                    article.published_at = None
                article.save(update_fields=["status", "published_at"])
                record_version(article, "approval")
            run.outcome = saved_status
        attempt.status = WorkflowStepRun.Status.SUCCEEDED
        attempt.output = output
        attempt.summary = summary[:300]
        attempt.finished_at = now
        attempt.save()
        run.current_step = None
        run.step_started_at = None
        run.retry_at = None
        run.attempts = 0
        run.error = run.error_code = ""
        run.status = Status.SUCCEEDED
        breaker.record_success(Workflow, run.workflow_id)
        run.finished_at = now
        run.save()
        return

    if action in {"approve", "timeout_approve"}:
        previous = context.get("last_review") or {}
        context["last_review"] = {
            "approved": True,
            "score": previous.get("score"),
            "feedback": comment,
            "issues": [],
        }
    elif action == "changes":
        context["last_review"] = {"approved": False, "feedback": comment, "issues": [comment]}

    target, limit_reached = advance(step, run.workflow_steps, context, attempt.iteration)
    if limit_reached:
        summary = f"{summary}. Limite de tentativas atingido."

    attempt.status = WorkflowStepRun.Status.SUCCEEDED
    attempt.output = output
    attempt.summary = summary[:300]
    attempt.finished_at = now
    attempt.save()
    run.current_step = target
    run.step_started_at = None
    run.retry_at = None
    run.attempts = 0
    run.error = run.error_code = ""
    if target is None:
        if run.article_id is None and context.get("article"):
            _finish_unpublished(run, "review")
        run.status = Status.SUCCEEDED
        breaker.record_success(Workflow, run.workflow_id)
        run.finished_at = now
    else:
        run.status = Status.RUNNING
        run.finished_at = None
    run.save()


@transaction.atomic
def expire_approvals(now=None):
    now = now or timezone.now()
    expired = 0
    runs = WorkflowRun.objects.select_for_update(skip_locked=True).filter(status=Status.WAITING).order_by("pk")
    for run in runs:
        attempt = (
            run.steps.select_for_update()
            .filter(status=WorkflowStepRun.Status.WAITING)
            .order_by("-pk")
            .first()
        )
        if attempt is None:
            continue
        waiting_until = _parse_waiting_until(attempt.output)
        if waiting_until is None or waiting_until > now:
            continue
        step = next((item for item in run.workflow_steps if item["key"] == run.current_step), None)
        if step is None or step["kind"] != StepKind.APPROVAL:
            continue
        if step["config"].get("on_timeout", "review") == "approve":
            decision = "timeout_approve"
        else:
            decision = "timeout_review"
        apply_approval_decision(
            run, step, attempt, now, action=decision, decision=decision, decided_by=None, comment="",
        )
        expired += 1
    return expired


@transaction.atomic
def claim_next_step(now=None):
    now = now or timezone.now()
    run = (
        WorkflowRun.objects.select_for_update(skip_locked=True).filter(
            status__in=[Status.PENDING, Status.RUNNING], scheduled_for__lte=now, step_started_at__isnull=True,
        ).filter(Q(retry_at__isnull=True) | Q(retry_at__lte=now))
        .order_by("scheduled_for", "pk").first()
    )
    if run is None:
        return None
    step = next(step for step in run.workflow_steps if step["key"] == run.current_step)
    run.status = Status.RUNNING
    if run.started_at is None and run.target_article_id is None:
        run.context["persona_id"] = choose_run_persona(run)
    run.started_at = run.started_at or now
    run.step_started_at = now
    run.retry_at = None
    run.attempts += 1
    run.save(update_fields=["context", "status", "started_at", "attempts", "retry_at", "step_started_at"])
    attempt = WorkflowStepRun.objects.create(
        run=run, step_key=step["key"], step_name=step["name"], kind=step["kind"],
        iteration=run.context["visits"].get(step["key"], 0) + 1, started_at=now,
    )
    return run, step, attempt


def _run_step(run, step, runner):
    kind = step["kind"]
    _, needs_agent, needs_article, _, _ = KINDS[kind]
    if needs_article and not run.context.get("article"):
        raise InvalidData("the step requires an article in the workflow context", code="no_article_yet")
    if kind == StepKind.PUBLISH:
        return StepResult({}, "Artigo salvo")

    agent = None
    if needs_agent:
        agent = WritingAgent.objects.filter(pk=step["agent_id"]).first()
        if agent is None:
            raise InvalidData("the writing agent no longer exists", code="step_agent_not_found")
    api_key = get_api_key(agent.provider if agent else "openai")
    category_id = run_category_id(run)
    recent_articles = Article.objects.all()
    if category_id is not None:
        recent_articles = recent_articles.filter(category_id=category_id)
    article = run.context.get("article") or {}
    topic = run.topic or article.get("title") or (" ".join(agent.topics) if agent else "")
    experience = run.context.get("experience", [])
    if kind in {StepKind.DRAFT, StepKind.REWRITE}:
        experience = experience_material(topic, agent.pk)
        run.context["experience"] = experience
    link_topic = topic if kind in {StepKind.DRAFT, StepKind.REWRITE} else None
    links = internal_link_candidates(topic=link_topic)
    return (runner or get_runner()).run(StepRequest(
        kind=kind, instructions=step["instructions"], config=step["config"], context=run.context,
        topic=run.topic, api_key=api_key, agent=agent,
        avoid_titles=list(recent_articles.order_by("-created_at").values_list("title", flat=True)[:AVOID_TITLES_LIMIT]),
        internal_links=links,
        topic_opportunities=[] if run.topic or run.target_article_id else topic_opportunities(),
        experience=experience,
    ))


def _save_article(run, status):
    author = generated_article_author(run.created_by, run.workflow.created_by)
    generated = normalize_generated_article(
        GeneratedArticle.model_validate(run.context["article"]), orient_diagrams=False,
    )
    data = ArticleIn(
        title=generated.title[:200], content=generated.content,
        excerpt=make_excerpt(generated.excerpt, 300),
        meta_description=make_excerpt(generated.meta_description, 160),
        category_id=run_category_id(run),
        tags=(run.workflow_defaults["default_tags"] + generated.tags)[:10],
        status=status, origin="ai",
    )
    payload = data.model_dump()
    payload["cover_image_url"] = run.context.get("cover_image_url")
    editor_id = run.context.get("approval_editor_id")
    editor = get_user_model().objects.filter(pk=editor_id).first() if editor_id else None
    # A escolha vale desde o início do run, mesmo se a persona foi desativada durante a revisão.
    persona_id = run.context.get("persona_id")
    persona = Persona.objects.select_for_update().filter(pk=persona_id).first() if persona_id else None
    run.article = create_article_service(
        author, version_source="approval" if editor_id else "workflow", editor=editor, run_persona=persona, **payload,
    )
    if sources := normalize_sources(run.context):
        run.article.sources = sources
        run.article.save(update_fields=["sources"])
    run.outcome = status


def _finish_unpublished(run, status):
    """Fim do run sem a etapa de publicação. Nos fluxos de atualização o artigo publicado não muda:
    o texto novo fica no contexto, esperando o admin aplicar pela fila de revisão."""
    if run.target_article_id is None:
        _save_article(run, status)
    elif status == "draft":  # rejeitado na aprovação manual: nada a aplicar
        run.outcome = None
    else:
        notify(
            "refresh_pending", "Atualização pendente", f"Revise a atualização de {run.target_article.title}.",
            "/admin/revisao", level="info", dedupe_key=f"refresh:{run.pk}",
        )
        run.context["pending_refresh"] = True
        run.outcome = WorkflowRun.Outcome.REVIEW


def _publish_refresh(run, status):
    target = run.target_article
    refreshed = status == "published"
    if refreshed:
        run.article = apply_refresh(run)
        run.outcome = WorkflowRun.Outcome.PUBLISHED
    else:
        _finish_unpublished(run, "review")
    return {"article_id": target.pk, "slug": target.slug, "status": target.status, "refreshed": refreshed}


def _store_cover(run, result):
    uploaded = SimpleUploadedFile("capa.png", result.image_bytes, content_type="image/png")
    return store_media(uploaded, uploaded_by=run.created_by)


def _finish_cover_job(job, now, error=""):
    job.pop("started_at", None)
    job.update(status="failed" if error else "done", error=error, finished_at=_iso(now))


@transaction.atomic
def claim_cover_job(now):
    run = (
        WorkflowRun.objects.select_for_update(skip_locked=True)
        .filter(status=Status.WAITING, context__cover_job__status="pending")
        .order_by("context__cover_job__requested_at", "pk").first()
    )
    if run:
        run.context["cover_job"].update(status="running", started_at=_iso(now))
        run.save(update_fields=["context"])
    return run


def execute_cover_job(run):
    job = run.context["cover_job"]
    step = next((item for item in run.workflow_steps if item["kind"] == StepKind.IMAGE), {})
    error = ""
    try:
        request = StepRequest(
            kind=StepKind.IMAGE, instructions=step.get("instructions", ""), config=step.get("config", {}),
            context=run.context, topic=run.topic, api_key=cover_api_key(),
        )
        result = generate_image(request, reviewer_prompt=job["prompt"])
        breaker.resolve_no_credit("openai")
        media = _store_cover(run, result)
    except NoCreditError as exc:
        error = str(exc)
        breaker.notify_no_credit(exc.provider, "/admin/revisao")
    except (WriterError, ServiceError) as exc:
        error = str(exc) if not isinstance(exc, InvalidData) else "Não foi possível salvar a capa"
    except Exception:
        error = "Não foi possível gerar ou salvar a capa"

    with transaction.atomic():
        locked = WorkflowRun.objects.select_for_update().get(pk=run.pk)
        current = locked.context.get("cover_job")
        # A aprovação ou a recuperação de um job expirado pode ter encerrado esta tentativa.
        if current != job:
            return
        if locked.status != Status.WAITING:
            error = REVIEW_ENDED
        fields = ["context"]
        if not error:
            locked.context["cover_image_url"] = media.url
            locked.input_tokens += result.input_tokens
            locked.output_tokens += result.output_tokens
            fields.extend(["input_tokens", "output_tokens"])
            # A regeneration is a separate billable request, even on flows without an image step.
            locked.steps.create(
                step_key=step.get("key", "cover"), step_name="Regerar capa", kind=StepKind.IMAGE,
                iteration=locked.steps.filter(kind=StepKind.IMAGE).count() + 1,
                status=WorkflowStepRun.Status.SUCCEEDED, summary="Capa regerada",
                output={"cover_image_url": media.url, "media_id": media.pk},
                model_used=result.model_used, input_tokens=result.input_tokens, output_tokens=result.output_tokens,
                started_at=datetime.fromisoformat(job["started_at"]), finished_at=timezone.now(),
            )
        _finish_cover_job(current, timezone.now(), error)
        locked.save(update_fields=fields)


def _advance(run, step, attempt, result):
    context = run.context
    output = result.output
    context["visits"][step["key"]] = attempt.iteration
    summary = result.summary
    match step["kind"]:
        case StepKind.RESEARCH:
            context["research_notes"] = output["notes"]
            output = {**output, "sources": filter_sources(output.get("sources", []), source_policy())}
            context["sources"] = output["sources"]
        case StepKind.DRAFT | StepKind.REWRITE:
            context.pop("approval_editor_id", None)
            # Normaliza o que a IA escreveu já aqui (inclusive fluxograma largo vira vertical), para a revisão
            # ver o texto final; depois disso a direção escolhida por quem revisa é respeitada.
            article = normalize_generated_article(GeneratedArticle.model_validate(output["article"])).model_dump()
            if "sources" in output["article"]:
                context["sources"] = output["article"]["sources"]
            normalize_sources(context)
            output = {**output, "article": article}
            context["article"] = article
        case StepKind.IMAGE:
            media = _store_cover(run, result)
            output = {**output, "cover_image_url": media.url, "media_id": media.pk}
            context["cover_image_url"] = media.url
        case StepKind.REVIEW:
            article = context.get("article") or {}
            hits = detect_slop(
                f"{article.get('content', '')}\n{article.get('title', '')}\n{article.get('excerpt', '')}"
            )
            slop_penalty_value = slop_penalty(hits)
            llm_score = output["score"]
            unsupported_claims = list(output.get("unsupported_claims") or [])
            fact_penalty = min(25, 5 * len(unsupported_claims))
            experience_penalty = 10 if context.get("experience") and output.get("experience_used") is False else 0
            exclude_ids = {run.article_id, getattr(run, "target_article_id", None)}
            duplicate = find_duplicate_article(article, exclude_ids=exclude_ids)
            duplicate_penalty = 15 if duplicate else 0
            competitors = find_blocked_mentions(context_article(context), source_policy())
            competitor_penalty = 30 if competitors else 0
            penalty = slop_penalty_value + fact_penalty + experience_penalty + duplicate_penalty + competitor_penalty
            score = max(0, llm_score - penalty)
            output = {**output, "score": score}
            issues = list(output.get("issues") or [])
            if hits:
                issues.append(
                    "Remova clichês de IA: "
                    + ", ".join(f"{hit['phrase']} ({hit['count']}×)" for hit in hits)
                )
            if unsupported_claims:
                issues.append("Afirmações sem fonte: " + "; ".join(unsupported_claims))
            if experience_penalty:
                issues.append("Use ao menos um case ou dado real da base de conhecimento")
            if duplicate:
                issues.append(f"Tema muito parecido com: {duplicate['title']} (/artigos/{duplicate['slug']})")
            if competitors:
                issues.append(
                    "Remova menções e links a concorrentes: "
                    + ", ".join(f"{hit['name']} ({hit['count']}×)" for hit in competitors)
                )
            output["competitors"] = competitors
            output["issues"] = issues
            output["approved"] = not competitors and score >= step["config"].get("threshold", 80)
            output["slop"] = {"hits": hits, "penalty": slop_penalty_value, "llm_score": llm_score}
            output["penalties"] = {
                "slop": slop_penalty_value,
                "fact_check": fact_penalty,
                "experience": experience_penalty,
                "duplicate": duplicate_penalty,
                "competitors": competitor_penalty,
            }
            output["fact_check"] = {"unsupported_claims": unsupported_claims}
            output["duplicate_of"] = (
                {"title": duplicate["title"], "slug": duplicate["slug"]} if duplicate else None
            )
            context["last_review"] = {
                **{key: output[key] for key in ("score", "approved", "feedback")},
                "issues": issues,
                "llm_score": llm_score,
                "penalties": output["penalties"],
                "unsupported_claims": unsupported_claims,
            }
        case StepKind.PUBLISH if run.target_article_id is not None:
            output = _publish_refresh(run, step["config"].get("status", "published"))
        case StepKind.PUBLISH:
            _save_article(run, step["config"].get("status", "published"))
            output = {"article_id": run.article_id, "slug": run.article.slug, "status": run.article.status}

    if result.model_used:  # a API respondeu: o saldo voltou
        breaker.resolve_no_credit((step.get("agent") or {}).get("provider", "openai"))

    target = None
    if step["kind"] != StepKind.PUBLISH:
        target, limit_reached = advance(step, run.workflow_steps, context, attempt.iteration)
        if limit_reached:
            summary = f"{summary}. Limite de tentativas atingido."

    attempt.status = WorkflowStepRun.Status.SUCCEEDED
    attempt.output = output
    attempt.summary = summary[:300]
    attempt.input_tokens = result.input_tokens
    attempt.output_tokens = result.output_tokens
    attempt.model_used = result.model_used[:100]
    attempt.finished_at = timezone.now()
    attempt.save()

    run.current_step = target
    run.step_started_at = None
    run.input_tokens += result.input_tokens
    run.output_tokens += result.output_tokens
    run.attempts = 0
    run.error = run.error_code = ""
    if target is None:
        if run.article_id is None and context.get("article"):
            _finish_unpublished(run, "review")
        run.status = Status.SUCCEEDED
        breaker.record_success(Workflow, run.workflow_id)
        run.finished_at = attempt.finished_at
    run.save()


def _lock_attempt(run_id, attempt_id):
    run = WorkflowRun.objects.select_for_update().filter(pk=run_id, status=Status.RUNNING).first()
    if run is None:
        return None, None
    attempt = run.steps.filter(pk=attempt_id, status=WorkflowStepRun.Status.RUNNING).first()
    return run, attempt


def execute_step(run, step, attempt, runner: StepRunner | None = None, now=None):
    now = now or timezone.now()
    if step["kind"] == StepKind.APPROVAL:
        with transaction.atomic():
            locked_run, active_attempt = _lock_attempt(run.pk, attempt.pk)
            if active_attempt is not None:
                if not locked_run.context.get("article"):
                    _fail_step(
                        locked_run, active_attempt,
                        "the step requires an article in the workflow context", "no_article_yet", now,
                    )
                else:
                    _enter_waiting(locked_run, step, active_attempt, now)
        return
    try:
        result = _run_step(run, step, runner)
        with transaction.atomic():
            locked_run, active_attempt = _lock_attempt(run.pk, attempt.pk)
            if active_attempt is not None:
                _advance(locked_run, step, active_attempt, result)
        return
    except ServiceError as exc:
        message, code, retryable = str(exc), exc.code or "step_failed", False
    except NoCreditError as exc:
        message, code, retryable = str(exc), "no_credit", False
        breaker.notify_no_credit(exc.provider, f"/admin/fluxos/execucoes/{run.pk}")
    except WriterError as exc:
        message, code, retryable = str(exc), "step_failed", exc.retryable
    except Exception:
        logger.exception("workflow run %s step %s failed", run.pk, step["key"])
        message, code, retryable = "unexpected workflow step error", "step_failed", False

    with transaction.atomic():
        locked_run, active_attempt = _lock_attempt(run.pk, attempt.pk)
        if active_attempt is not None:
            _fail_step(locked_run, active_attempt, message, code, timezone.now(), retryable=retryable)


def run_workflow_tick(runner: StepRunner | None = None, now=None) -> int:
    now = now or timezone.now()
    expired = expire_approvals(now)
    recover_stale_runs(now)
    enqueue_recurring_runs(now)
    cover = claim_cover_job(now)
    if cover:
        execute_cover_job(cover)
        return 1
    claimed = claim_next_step(now)
    if claimed is None:
        return 1 if expired else 0
    execute_step(*claimed, runner=runner, now=now)
    return 1
