from decimal import Decimal

import pytest
from django.utils import timezone

from apps.workflows.models import WorkflowRun, WorkflowStepRun

pytestmark = pytest.mark.django_db


def test_estimate_staff_and_unknown_model(staff_api, reader_api, agent_factory):
    agent = agent_factory(model="claude-unknown")
    body = {"steps": [{"key": "pesquisa", "name": "Pesquisa", "kind": "research", "agent_id": agent.pk}]}
    assert reader_api.post("/workflows/estimate", body).status_code == 403
    response = staff_api.post("/workflows/estimate", body)
    assert response.status_code == 200
    data = response.json()
    row = data["steps"][0]
    assert row["usd"] is None and "claude-unknown" in data["notes"][0]
    assert (row["input_tokens"], row["output_tokens"]) == (8000, 4000)
    assert data["total_min_usd"] == data["total_max_usd"] == "0.00"


def test_overrides_and_catalog(staff_api, agent_factory):
    agent = agent_factory()
    draft = {"kind": "draft", "key": "draft", "name": "Texto", "agent_id": agent.pk}
    body = {"name": "Fluxo", "steps": [draft]}
    draft["config"] = {"model": "gpt-5.4"}
    response = staff_api.post("/workflows", body)
    assert response.status_code == 400 and "provedor" in response.json()["detail"]
    draft["config"] = {"effort": "other"}
    assert staff_api.post("/workflows", body).status_code == 422
    draft["config"] = {"model": "", "effort": ""}
    assert staff_api.post("/workflows", body).status_code == 201
    fields = {
        item["kind"]: {field["name"]: field for field in item["config_fields"]}
        for item in staff_api.get("/workflows/step-kinds").json()
    }
    for kind in ("research", "draft", "rewrite", "review"):
        assert fields[kind]["model"]["default"] == ""
        assert fields[kind]["effort"]["options"] == ["low", "medium", "high", "xhigh"]
    assert fields["image"]["quality"]["default"] == "medium"


def test_run_and_execution_costs(staff_api, workflow_factory, job_factory):
    now = timezone.now()
    run = WorkflowRun.objects.create(workflow=workflow_factory(), scheduled_for=now, input_tokens=300, output_tokens=4500)
    for kind, model in [("image", "gpt-image-2.5-flare"), ("review", "unknown"), ("draft", "claude-sonnet-5-5")]:
        WorkflowStepRun.objects.create(
            run=run, step_key=kind, kind=kind, iteration=1, started_at=now, model_used=model,
            input_tokens=100, output_tokens=1500,
        )
    job_factory(model_used="gpt-5.4-mini", input_tokens=1000, output_tokens=100)
    data = staff_api.get(f"/workflow-runs/{run.pk}").json()
    assert data["cost_partial"] and Decimal(data["cost_usd"]) == Decimal("0.0607")
    assert Decimal(data["steps"][0]["cost_usd"]) == Decimal("0.0455")
    assert data["steps"][1]["cost_usd"] is None
    costs = {item["type"]: Decimal(item["cost_usd"]) for item in staff_api.get("/executions").json()["items"]}
    assert costs == {"workflow": Decimal("0.0607"), "agent": Decimal("0.0012")}
