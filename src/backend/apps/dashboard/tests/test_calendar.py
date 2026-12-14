from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from apps.agents.models import GenerationJob
from apps.dashboard.calendar import MAX_PROJECTED_PER_SOURCE, calendar_service
from apps.workflows.models import Workflow, WorkflowRun, WorkflowStepRun
from core.exceptions import InvalidData, NotAllowed

pytestmark = pytest.mark.django_db

SP = ZoneInfo("America/Sao_Paulo")
NOW = datetime(2026, 12, 14, 12, 0, tzinfo=SP)


def events(user, start="2026-12-01", end="2026-12-31", now=NOW):
    return calendar_service(user, date.fromisoformat(start), date.fromisoformat(end), now=now)["events"]


def of_kind(items, kind):
    return [item for item in items if item["kind"] == kind]


def workflow_run(workflow, **extra):
    defaults = {"scheduled_for": NOW, "workflow_steps": [], "workflow_defaults": {}}
    return WorkflowRun.objects.create(workflow=workflow, **{**defaults, **extra})


def test_requires_staff(reader):
    with pytest.raises(NotAllowed):
        events(reader)


@pytest.mark.parametrize(("start", "end"), [("2026-12-10", "2026-12-09"), ("2026-01-01", "2026-03-05")])
def test_invalid_range(staff, start, end):
    with pytest.raises(InvalidData) as error:
        events(staff, start, end)
    assert error.value.code == "invalid_range"


def test_range_limit_is_inclusive_of_62_days(staff):
    assert events(staff, "2026-01-01", "2026-03-04") == []  # 62 dias depois
    assert events(staff, "2026-12-01", "2026-12-01") == []


def test_published_and_scheduled_articles(staff, article_factory, category_factory):
    category = category_factory("Python")
    published = article_factory("Publicado", published_at=datetime(2026, 12, 5, 10, 0, tzinfo=SP), category=category)
    scheduled = article_factory("Agendado", published_at=datetime(2026, 12, 20, 9, 0, tzinfo=SP))
    article_factory("Fora do período", published_at=datetime(2026, 11, 20, 9, 0, tzinfo=SP))
    article_factory("Rascunho", published=False)
    items = events(staff)
    assert [(item["kind"], item["title"]) for item in items] == [("published", "Publicado"), ("scheduled", "Agendado")]
    first, second = items
    assert first == {
        "id": f"published:{published.pk}", "kind": "published", "at": published.published_at, "title": "Publicado",
        "subtitle": "Python", "status": "published", "link": "/admin/artigos/publicado", "projected": False,
    }
    assert second["id"] == f"scheduled:{scheduled.pk}" and second["status"] == "scheduled"
    assert second["subtitle"] is None and second["projected"] is False


def test_range_uses_local_day_boundaries(staff, article_factory):
    article_factory("Meia-noite local", published_at=datetime(2026, 12, 2, 0, 30, tzinfo=SP))
    article_factory("Último segundo", published_at=datetime(2026, 12, 1, 23, 59, tzinfo=SP))
    assert [item["title"] for item in events(staff, "2026-12-02", "2026-12-02")] == ["Meia-noite local"]


def test_agent_projection_and_real_jobs(staff, agent_factory, job_factory):
    agent = agent_factory("Diário", cron_expression="0 9 * * *")
    agent_factory("Inativo", cron_expression="0 9 * * *", is_active=False)
    agent_factory("Só em fluxos", cron_expression="0 9 * * *", flow_only=True)
    agent_factory("Sem cron")
    job = job_factory(agent, scheduled_for=datetime(2026, 12, 10, 9, 0, tzinfo=SP), status="succeeded", topic="Django")
    job_factory(agent, scheduled_for=datetime(2026, 12, 11, 9, 0, tzinfo=SP), status=GenerationJob.Status.CANCELLED)
    items = of_kind(events(staff), "agent_run")
    real = [item for item in items if not item["projected"]]
    projected = [item for item in items if item["projected"]]
    assert [item["id"] for item in real] == [f"agent_run:{job.pk}"]
    assert real[0]["status"] == "succeeded" and real[0]["subtitle"] == "Django" and real[0]["title"] == "Diário"
    assert real[0]["link"] == f"/admin/agentes/{agent.pk}"
    assert {item["title"] for item in projected} == {"Diário"}
    assert len(projected) == 17  # 15/12 até 31/12, todo dia às 9h; nada antes de "agora"
    assert projected[0]["at"] == datetime(2026, 12, 15, 9, 0, tzinfo=SP)
    assert projected[0]["id"] == f"agent_run:{agent.pk}:{projected[0]['at'].isoformat()}"
    assert projected[0]["status"] is None and projected[0]["link"] == f"/admin/agentes/{agent.pk}"
    assert all(item["at"] > NOW for item in projected)


def test_projection_is_limited_to_31_occurrences_and_range(staff, agent_factory):
    agent_factory("Frequente", cron_expression="0 * * * *")
    items = of_kind(events(staff, "2026-12-14", "2026-12-20"), "agent_run")
    assert len(items) == MAX_PROJECTED_PER_SOURCE
    assert items == sorted(items, key=lambda item: item["at"])
    short = of_kind(events(staff, "2026-12-14", "2026-12-14"), "agent_run")
    assert len(short) == 11 and short[-1]["at"].astimezone(SP).hour == 23  # 13h..23h


def test_projection_starts_at_range_start_when_in_future(staff, agent_factory):
    agent_factory("Diário", cron_expression="0 9 * * *")
    items = of_kind(events(staff, "2027-01-10", "2027-01-12", now=NOW), "agent_run")
    assert [item["at"] for item in items] == [datetime(2027, 1, d, 9, 0, tzinfo=SP) for d in (10, 11, 12)]


def test_workflow_projection_runs_and_mode(staff):
    refresh = Workflow.objects.create(name="Atualizar", mode="refresh", cron_expression="0 6 * * 1")
    news = Workflow.objects.create(name="Novos", cron_expression="0 8 * * *", topics=["a"])
    Workflow.objects.create(name="Inativo", cron_expression="0 8 * * *", is_active=False)
    Workflow.objects.create(name="Sem cron")
    done = workflow_run(refresh, scheduled_for=datetime(2026, 12, 7, 6, 0, tzinfo=SP), status="succeeded")
    workflow_run(news, scheduled_for=datetime(2026, 12, 8, 8, 0, tzinfo=SP), status="cancelled")
    workflow_run(news, scheduled_for=datetime(2026, 12, 9, 8, 0, tzinfo=SP), status="failed", topic="Tema")
    items = of_kind(events(staff), "workflow_run")
    real = [item for item in items if not item["projected"]]
    assert [item["id"] for item in real] == [f"workflow_run:{done.pk}", real[1]["id"]]
    assert real[0]["subtitle"] == "Atualizar · Atualização" and real[0]["status"] == "succeeded"
    assert real[0]["link"] == f"/admin/fluxos/execucoes/{done.pk}"
    assert real[1]["title"] == "Tema" and real[1]["subtitle"] == "Novos" and real[1]["status"] == "failed"
    projected = [item for item in items if item["projected"]]
    mondays = [item for item in projected if item["subtitle"] == "Atualizar · Atualização"]
    assert [item["at"].astimezone(SP).date().isoformat() for item in mondays] == ["2026-12-21", "2026-12-28"]
    assert mondays[0]["link"] == f"/admin/fluxos/{refresh.pk}"
    assert all(item["subtitle"] in {"Atualizar · Atualização", "Novos"} for item in projected)


def test_waiting_approval_at_deadline_or_now(staff):
    workflow = Workflow.objects.create(name="Humano")
    with_deadline = workflow_run(
        workflow, status="waiting", context={"article": {"title": "Texto pronto"}},
    )
    WorkflowStepRun.objects.create(
        run=with_deadline, step_key="aprovacao", step_name="Aprovação", kind="approval", iteration=1,
        status="waiting", started_at=NOW, output={"waiting_until": datetime(2026, 12, 16, 12, 0, tzinfo=SP).isoformat()},
    )
    without_deadline = workflow_run(workflow, status="waiting")
    WorkflowStepRun.objects.create(
        run=without_deadline, step_key="aprovacao", step_name="Aprovação", kind="approval", iteration=1,
        status="waiting", started_at=NOW, output={"waiting_until": None},
    )
    items = of_kind(events(staff), "waiting_approval")
    assert [item["id"] for item in items] == [f"waiting_approval:{without_deadline.pk}", f"waiting_approval:{with_deadline.pk}"]
    assert items[0]["at"] == NOW and items[0]["title"] == "Aprovação pendente"
    assert items[1]["at"] == datetime(2026, 12, 16, 12, 0, tzinfo=SP) and items[1]["title"] == "Texto pronto"
    assert items[1]["status"] == "waiting" and items[1]["link"] == "/admin/revisao" and items[1]["subtitle"] == "Humano"
    assert of_kind(events(staff, "2026-12-17", "2026-12-20"), "waiting_approval") == []


def test_chronological_order_across_kinds(staff, article_factory, agent_factory):
    agent_factory("Diário", cron_expression="0 9 * * *")
    article_factory("Depois", published_at=datetime(2026, 12, 15, 10, 0, tzinfo=SP))
    article_factory("Antes", published_at=datetime(2026, 12, 15, 8, 0, tzinfo=SP))
    items = events(staff, "2026-12-15", "2026-12-15")
    assert [item["title"] for item in items] == ["Antes", "Diário", "Depois"]
