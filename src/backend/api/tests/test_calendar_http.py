from datetime import timedelta

import pytest
from django.utils import timezone

from apps.workflows.models import Workflow, WorkflowRun

pytestmark = pytest.mark.django_db


def window(days=30):
    today = timezone.localdate()
    return {"start": today.isoformat(), "end": (today + timedelta(days=days)).isoformat()}


def test_requires_staff(api, reader_api):
    assert api.get("/calendar", window()).status_code == 401
    assert reader_api.get("/calendar", window()).status_code == 403


def test_returns_events_in_order(staff_api, article_factory, agent_factory, job_factory):
    now = timezone.now()
    article_factory("Agendado", published_at=now + timedelta(days=3))
    agent = agent_factory(cron_expression="0 9 * * *")
    job_factory(agent, scheduled_for=now + timedelta(days=1), status="pending")
    response = staff_api.get("/calendar", window())
    assert response.status_code == 200, response.content
    events = response.json()["events"]
    assert set(events[0]) == {"id", "kind", "at", "title", "subtitle", "status", "link", "projected"}
    assert [event["at"] for event in events] == sorted(event["at"] for event in events)
    kinds = {event["kind"] for event in events}
    assert {"scheduled", "agent_run"} <= kinds
    assert any(event["projected"] for event in events) and any(not event["projected"] for event in events)


@pytest.mark.parametrize("days", [63, -1])
def test_invalid_range(staff_api, days):
    response = staff_api.get("/calendar", window(days))
    assert response.status_code == 422
    assert response.json()["code"] == "invalid_range"


def test_max_range_ok_and_bad_params(staff_api):
    assert staff_api.get("/calendar", window(62)).status_code == 200
    assert staff_api.get("/calendar", {"start": "2026-12-01"}).status_code == 422
    assert staff_api.get("/calendar", {"start": "ontem", "end": "hoje"}).status_code == 422


def test_query_count_has_no_n_plus_one(
    staff_api, article_factory, agent_factory, job_factory, django_assert_max_num_queries,
):
    now = timezone.now()
    workflow = Workflow.objects.create(name="Fluxo", cron_expression="0 8 * * *", topics=["a"])
    for index in range(6):
        article_factory(f"Artigo {index}", published_at=now + timedelta(days=index, hours=1))
        agent = agent_factory(f"Agente {index}", cron_expression="0 9 * * *")
        job_factory(agent, scheduled_for=now + timedelta(days=index, hours=2))
        WorkflowRun.objects.create(
            workflow=workflow, scheduled_for=now + timedelta(days=index, hours=3), workflow_steps=[],
            workflow_defaults={}, status="waiting" if index % 2 else "pending",
        )
    with django_assert_max_num_queries(10):
        response = staff_api.get("/calendar", window(14))
    assert response.status_code == 200
    assert len(response.json()["events"]) > 30
