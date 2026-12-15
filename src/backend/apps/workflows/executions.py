"""Lista unificada de execuções: runs de fluxos + jobs de agentes, da mais nova para a mais antiga."""

from collections import defaultdict
from typing import Literal

from ninja import Field, Schema

from apps.agents.services import list_jobs_service
from apps.workflows.models import WorkflowStepRun
from apps.workflows.services import list_runs_service, recorded_cost, run_cost

ExecutionType = Literal["workflow", "agent"]
ExecutionStatus = Literal["pending", "running", "waiting", "succeeded", "failed", "cancelled", "canceled"]

PAGE_SIZE = 20
ERROR_MAX = 300


class ExecutionFilters(Schema):
    type: ExecutionType | None = None
    status: ExecutionStatus | None = None
    agent_id: int | None = None  # só jobs de agentes: implica type=agent
    page: int = Field(1, ge=1)


class ExecutionArticleOut(Schema):
    id: int
    slug: str
    title: str
    status: str


class ExecutionOut(Schema):
    type: ExecutionType
    id: int
    source_id: int
    source_name: str
    topic: str
    status: str
    trigger: str
    current_step: str | None
    outcome: str | None
    article: ExecutionArticleOut | None
    error: str
    input_tokens: int | None
    output_tokens: int | None
    cost_usd: str | None
    scheduled_for: str | None
    started_at: str | None
    finished_at: str | None
    created_at: str
    url: str


class ExecutionPageOut(Schema):
    items: list[ExecutionOut]
    count: int


def _iso(value):
    return value.isoformat() if value else None


def _article(article):
    if article is None:
        return None
    return {"id": article.pk, "slug": article.slug, "title": article.title, "status": article.status}


def _common(obj, kind, source, url):
    return {
        "type": kind, "id": obj.pk, "source_id": source.pk, "source_name": source.name, "topic": obj.topic,
        "status": obj.status, "trigger": obj.trigger, "article": _article(obj.article),
        "error": (obj.error or "")[:ERROR_MAX], "input_tokens": obj.input_tokens, "output_tokens": obj.output_tokens,
        "scheduled_for": _iso(obj.scheduled_for), "started_at": _iso(obj.started_at),
        "finished_at": _iso(obj.finished_at), "created_at": _iso(obj.created_at), "url": url,
        "_sort": (obj.created_at, kind == "workflow", obj.pk),
    }


def _from_run(run):
    return {
        **_common(run, "workflow", run.workflow, f"/admin/fluxos/execucoes/{run.pk}"),
        "current_step": run.current_step, "outcome": run.outcome,
    }


def _from_job(job):
    return {
        **_common(job, "agent", job.agent, f"/admin/execucoes?job={job.pk}"),
        "current_step": None, "outcome": None, "cost_usd": recorded_cost(job),
    }


def list_executions_service(
    user, type: str | None = None, status: str | None = None, page: int = 1, agent_id: int | None = None
) -> dict:
    """Mescla as duas listas sem carregar tabelas: cada lado entrega só `page * PAGE_SIZE` linhas.

    As `offset + PAGE_SIZE` mais novas do conjunto unido sempre estão entre as `offset + PAGE_SIZE`
    mais novas de cada lado, então o corte depois do merge é exato (e as permissões dos services valem).
    """
    if agent_id is not None:
        type = "agent"
    status = "cancelled" if status == "canceled" else status
    status_arg = status or None
    offset = (page - 1) * PAGE_SIZE
    take = offset + PAGE_SIZE
    rows: list[dict] = []
    count = 0
    if type in (None, "workflow"):
        runs = list_runs_service(user, status=status_arg)
        count += runs.count()
        rows += [_from_run(r) for r in runs.order_by("-created_at", "-pk")[:take]]
    if type in (None, "agent"):
        jobs = list_jobs_service(user, status=status_arg, agent_id=agent_id)
        count += jobs.count()
        rows += [_from_job(j) for j in jobs.order_by("-created_at", "-pk")[:take]]
    rows.sort(key=lambda r: r["_sort"], reverse=True)
    items = [{k: v for k, v in r.items() if k != "_sort"} for r in rows[offset:take]]
    workflows = [item for item in items if item["type"] == "workflow"]
    steps = defaultdict(list)
    for step in WorkflowStepRun.objects.filter(run_id__in=[item["id"] for item in workflows]).order_by().only(
        "run_id", "model_used", "kind", "input_tokens", "output_tokens",
    ):
        steps[step.run_id].append(step)
    for item in workflows:
        item["cost_usd"] = run_cost(steps[item["id"]])
    return {"items": items, "count": count}
