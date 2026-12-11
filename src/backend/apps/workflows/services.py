import random
import re
from datetime import datetime

from django.db import IntegrityError, transaction
from django.db.models import Prefetch
from django.utils import timezone
from pydantic_core import PydanticCustomError

from apps.agents.models import GenerationJob, WritingAgent
from apps.agents.schemas import _clean_cron
from apps.agents.scheduling import next_run
from apps.agents.services import AVOID_TITLES_LIMIT, _resolve_category
from apps.articles.models import Article, Category
from apps.workflows import catalog
from apps.workflows.models import Workflow, WorkflowRun, WorkflowStep
from apps.workflows.transitions import validate_transitions
from core.exceptions import Conflict, InvalidData, NotFound
from core.permissions import ensure_staff

Status = GenerationJob.Status
Trigger = GenerationJob.Trigger
STEP_KEY = re.compile(r"[a-z][a-z0-9_]{0,39}")


def _workflows():
    return Workflow.objects.select_related("category", "created_by").prefetch_related(
        Prefetch("steps", queryset=WorkflowStep.objects.select_related("agent")),
        Prefetch("runs", queryset=_runs()[:1], to_attr="latest_runs"),
    )


def _runs():
    return WorkflowRun.objects.select_related("workflow", "article")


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


def workflow_problems(workflow):
    return [
        {"code": "step_agent_required", "step_key": step.key, "message": "A etapa precisa de um agente."}
        for step in workflow.steps.all()
        if catalog.KINDS[step.kind][1] and step.agent_id is None
    ]


def _valid_config(value, spec):
    if spec["type"] == "int":
        return type(value) is int and spec["min"] <= value <= spec["max"]
    if spec["type"] == "enum":
        return value in spec["options"]
    return isinstance(value, str) and (spec["name"] != "model" or bool(value.strip()))


def _validate_steps(steps):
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

    agents = WritingAgent.objects.in_bulk({step["agent_id"] for step in steps if step["agent_id"] is not None})
    for index, step in enumerate(steps):
        _, needs_agent, _, fields, _ = catalog.KINDS[step["kind"]]
        agent_id = step["agent_id"]
        prefix = f"steps.{index}"
        if agent_id is None and needs_agent:
            raise InvalidData("a writing agent is required", code="step_agent_required", field=f"{prefix}.agent_id")
        if agent_id is not None and agent_id not in agents:
            raise InvalidData("writing agent does not exist", code="step_agent_not_found", field=f"{prefix}.agent_id")
        config = step["config"]
        specs = {item["name"]: item for item in [*fields, catalog.MAX_VISITS]}
        if not isinstance(config, dict) or any(
            key not in specs or not _valid_config(value, specs[key]) for key, value in config.items()
        ):
            raise InvalidData("invalid step config", code="invalid_step_config", field=f"{prefix}.config")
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
    if workflow.cron_expression and not workflow.topics:
        raise InvalidData("recurring workflows need at least one topic",
                          code="recurring_needs_topics", field="cron_expression")
    if {"cron_expression", "is_active"} & data.keys():
        workflow.next_run_at = (
            next_run(workflow.cron_expression) if workflow.is_active and workflow.cron_expression else None
        )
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


def enqueue_run(workflow, *, trigger, scheduled_for, topic="", user=None):
    steps = [_snapshot_step(step) for step in workflow.steps.select_related("agent")]
    _validate_steps(steps)
    return WorkflowRun.objects.create(
        workflow=workflow, trigger=trigger, topic=topic or _choose_topic(workflow), scheduled_for=scheduled_for,
        created_by=user, current_step=steps[0]["key"], workflow_steps=steps, context={"visits": {}},
        workflow_defaults={"category_id": workflow.category_id, "default_tags": workflow.default_tags},
    )


@transaction.atomic
def create_run_service(user, workflow_id, topic="", scheduled_for: datetime | None = None):
    workflow = _locked_workflow(user, workflow_id)
    if not workflow.is_active:
        raise InvalidData("workflow is inactive", code="workflow_inactive")
    return enqueue_run(
        workflow, trigger=Trigger.SCHEDULED if scheduled_for else Trigger.MANUAL,
        topic=topic, scheduled_for=scheduled_for or timezone.now(), user=user,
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


def run_category_id(run):
    category_id = run.workflow_defaults["category_id"]
    return category_id if Category.objects.filter(pk=category_id).exists() else None
