"""Calendário editorial: artigos publicados e agendados, execuções reais e previstas de agentes e fluxos."""

from datetime import date, datetime, time, timedelta

from django.utils import timezone

from apps.agents.models import GenerationJob, WritingAgent
from apps.agents.scheduling import next_run
from apps.articles.models import Article
from apps.workflows.models import Workflow, WorkflowRun, WorkflowStepRun
from core.exceptions import InvalidData
from core.permissions import ensure_staff

MAX_RANGE_DAYS = 62
MAX_PROJECTED_PER_SOURCE = 31
RUN_STATUSES = [
    GenerationJob.Status.PENDING, GenerationJob.Status.RUNNING,
    GenerationJob.Status.SUCCEEDED, GenerationJob.Status.FAILED,
]


def _event(kind, pk, at, title, *, subtitle=None, status=None, link, projected=False, suffix=""):
    return {
        "id": f"{kind}:{pk}{suffix}", "kind": kind, "at": at, "title": title, "subtitle": subtitle,
        "status": status, "link": link, "projected": projected,
    }


def _bounds(start: date, end: date):
    if end < start or (end - start).days > MAX_RANGE_DAYS:
        raise InvalidData(
            f"the range must be between 0 and {MAX_RANGE_DAYS} days", code="invalid_range", field="end",
        )
    zone = timezone.get_current_timezone()
    first = timezone.make_aware(datetime.combine(start, time.min), zone)
    last = timezone.make_aware(datetime.combine(end + timedelta(days=1), time.min), zone)
    return first, last


def _occurrences(expression, first, last, now):
    """Próximas ocorrências da cron dentro do período e a partir de agora (mesmo helper do agendador)."""
    after = max(first - timedelta(seconds=1), now)
    for _ in range(MAX_PROJECTED_PER_SOURCE):
        after = next_run(expression, after=after)
        if after >= last:
            return
        yield after


def _article_events(first, last, now):
    articles = Article.objects.filter(
        status=Article.Status.PUBLISHED, published_at__gte=first, published_at__lt=last,
    ).select_related("category")
    for article in articles:
        scheduled = article.published_at > now
        yield _event(
            "scheduled" if scheduled else "published", article.pk, article.published_at, article.title,
            subtitle=article.category.name if article.category else None,
            status="scheduled" if scheduled else "published", link=f"/admin/artigos/{article.slug}",
        )


def _agent_events(first, last, now):
    jobs = GenerationJob.objects.filter(
        scheduled_for__gte=first, scheduled_for__lt=last, status__in=RUN_STATUSES,
    ).select_related("agent")
    for job in jobs:
        yield _event(
            "agent_run", job.pk, job.scheduled_for, job.agent.name, subtitle=job.topic or None,
            status=job.status, link=f"/admin/agentes/{job.agent_id}",
        )
    agents = WritingAgent.objects.filter(paused_at__isnull=True, is_active=True, flow_only=False).exclude(cron_expression="")
    for agent in agents:
        for at in _occurrences(agent.cron_expression, first, last, now):
            yield _event(
                "agent_run", agent.pk, at, agent.name, link=f"/admin/agentes/{agent.pk}", projected=True,
                suffix=f":{at.isoformat()}",
            )


def _workflow_subtitle(workflow):
    return f"{workflow.name} · Atualização" if workflow.mode == Workflow.Mode.REFRESH else workflow.name


def _workflow_events(first, last, now):
    runs = WorkflowRun.objects.filter(
        scheduled_for__gte=first, scheduled_for__lt=last, status__in=RUN_STATUSES,
    ).select_related("workflow")
    for run in runs:
        yield _event(
            "workflow_run", run.pk, run.scheduled_for, run.topic or "Execução do fluxo",
            subtitle=_workflow_subtitle(run.workflow), status=run.status, link=f"/admin/fluxos/execucoes/{run.pk}",
        )
    workflows = Workflow.objects.filter(paused_at__isnull=True, is_active=True).exclude(cron_expression="")
    for workflow in workflows:
        for at in _occurrences(workflow.cron_expression, first, last, now):
            yield _event(
                "workflow_run", workflow.pk, at, "Execução do fluxo", subtitle=_workflow_subtitle(workflow),
                link=f"/admin/fluxos/{workflow.pk}", projected=True, suffix=f":{at.isoformat()}",
            )


def _waiting_events(first, last, now):
    runs = list(WorkflowRun.objects.filter(status=GenerationJob.Status.WAITING).select_related("workflow"))
    if not runs:
        return
    deadlines = {}
    steps = WorkflowStepRun.objects.filter(
        run_id__in=[run.pk for run in runs], status=WorkflowStepRun.Status.WAITING,
    ).order_by("pk")
    for step in steps:
        deadlines[step.run_id] = (step.output or {}).get("waiting_until")
    for run in runs:
        at = now
        raw = deadlines.get(run.pk)
        if raw:
            try:
                at = datetime.fromisoformat(str(raw))
            except ValueError:
                pass
            else:
                at = timezone.make_aware(at) if timezone.is_naive(at) else at
        if first <= at < last:
            yield _event(
                "waiting_approval", run.pk, at, (run.context.get("article") or {}).get("title") or "Aprovação pendente",
                subtitle=_workflow_subtitle(run.workflow), status=run.status, link="/admin/revisao",
            )


def calendar_service(user, start: date, end: date, now=None) -> dict:
    ensure_staff(user)
    first, last = _bounds(start, end)
    now = now or timezone.now()
    events = [
        *_article_events(first, last, now), *_agent_events(first, last, now),
        *_workflow_events(first, last, now), *_waiting_events(first, last, now),
    ]
    events.sort(key=lambda item: (item["at"], item["id"]))
    return {"events": events}
