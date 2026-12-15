from datetime import timedelta

import pytest
from django.utils import timezone

from apps.workflows.executions import ExecutionFilters, list_executions_service
from apps.workflows.models import WorkflowRun
from core.exceptions import NotAllowed

pytestmark = pytest.mark.django_db


@pytest.fixture
def mixed(job_factory, workflow_factory, staff):
    """4 itens, do mais novo ao mais antigo: run2, job2, run1, job1."""
    from apps.agents.models import GenerationJob

    workflow = workflow_factory()
    now = timezone.now()
    job1 = job_factory(topic="job1", status="failed", error="x" * 500)
    run1 = WorkflowRun.objects.create(workflow=workflow, topic="run1", scheduled_for=now, status="running", current_step="draft")
    job2 = job_factory(topic="job2", status="succeeded", input_tokens=10, output_tokens=5)
    run2 = WorkflowRun.objects.create(workflow=workflow, topic="run2", scheduled_for=now, status="succeeded", outcome="review")
    for offset, obj in zip((4, 3, 2, 1), (job1, run1, job2, run2)):
        type(obj).objects.filter(pk=obj.pk).update(created_at=now - timedelta(hours=offset))
    return {"job1": job1, "job2": job2, "run1": run1, "run2": run2, "workflow": workflow}


def test_mixed_list_newest_first(staff_api, mixed):
    body = staff_api.get("/executions").json()
    assert body["count"] == 4
    assert [i["topic"] for i in body["items"]] == ["run2", "job2", "run1", "job1"]
    assert [i["type"] for i in body["items"]] == ["workflow", "agent", "workflow", "agent"]


def test_item_fields_and_urls(staff_api, mixed):
    items = {i["topic"]: i for i in staff_api.get("/executions").json()["items"]}
    run1, job2, job1 = items["run1"], items["job2"], items["job1"]
    assert run1["url"] == f"/admin/fluxos/execucoes/{mixed['run1'].pk}"
    assert run1["source_id"] == mixed["workflow"].pk and run1["source_name"] == mixed["workflow"].name
    assert run1["current_step"] == "draft" and run1["status"] == "running"
    assert items["run2"]["outcome"] == "review"
    assert job2["url"] == f"/admin/execucoes?job={mixed['job2'].pk}"
    assert job2["source_name"] == mixed["job2"].agent.name
    assert job2["current_step"] is None and job2["outcome"] is None
    assert (job2["input_tokens"], job2["output_tokens"]) == (10, 5)
    assert len(job1["error"]) == 300
    assert job1["article"] is None and job1["created_at"]


def test_type_filter(staff_api, mixed):
    wf = staff_api.get("/executions", {"type": "workflow"}).json()
    assert wf["count"] == 2 and {i["type"] for i in wf["items"]} == {"workflow"}
    ag = staff_api.get("/executions", {"type": "agent"}).json()
    assert ag["count"] == 2 and {i["type"] for i in ag["items"]} == {"agent"}
    assert staff_api.get("/executions", {"type": "nope"}).status_code == 422


def test_status_filter_and_canceled_alias(staff_api, mixed):
    body = staff_api.get("/executions", {"status": "succeeded"}).json()
    assert {i["topic"] for i in body["items"]} == {"run2", "job2"}
    assert staff_api.get("/executions", {"status": "running"}).json()["count"] == 1
    WorkflowRun.objects.filter(pk=mixed["run1"].pk).update(status="cancelled")
    for value in ("canceled", "cancelled"):
        body = staff_api.get("/executions", {"status": value}).json()
        assert [i["topic"] for i in body["items"]] == ["run1"]


def test_pagination_across_both_types(staff_api, job_factory, workflow_factory):
    workflow = workflow_factory()
    now = timezone.now()
    expected = []
    for n in range(30):
        obj = (
            WorkflowRun.objects.create(workflow=workflow, topic=f"t{n}", scheduled_for=now)
            if n % 3 == 0
            else job_factory(topic=f"t{n}")
        )
        type(obj).objects.filter(pk=obj.pk).update(created_at=now - timedelta(minutes=30 - n))
        expected.append(f"t{n}")
    expected.reverse()
    p1 = staff_api.get("/executions").json()
    p2 = staff_api.get("/executions", {"page": 2}).json()
    p3 = staff_api.get("/executions", {"page": 3}).json()
    assert p1["count"] == p2["count"] == 30
    assert [i["topic"] for i in p1["items"]] == expected[:20]
    assert [i["topic"] for i in p2["items"]] == expected[20:]
    assert p3["items"] == []


def test_permissions(api, reader_api, mixed):
    assert api.get("/executions").status_code == 401
    res = reader_api.get("/executions")
    assert res.status_code == 403 and res.json()["code"] == "staff_required"


def test_service_denies_non_staff_and_merges(reader, staff, mixed):
    with pytest.raises(NotAllowed):
        list_executions_service(reader)
    with pytest.raises(NotAllowed):
        list_executions_service(reader, type="agent")
    out = list_executions_service(staff, **ExecutionFilters(type="workflow", status="running").model_dump())
    assert out["count"] == 1 and out["items"][0]["topic"] == "run1"
    assert list_executions_service(staff, page=2)["items"] == []


def test_agent_id_filter_only_jobs(staff_api, mixed):
    agent = mixed["job1"].agent
    body = staff_api.get("/executions", {"agent_id": agent.pk}).json()
    assert [i["topic"] for i in body["items"]] == ["job1"] and body["count"] == 1
