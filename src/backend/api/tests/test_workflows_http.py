from datetime import timedelta

import pytest
from django.utils import timezone

from apps.workflows.worker import claim_cover_job, run_workflow_tick

pytestmark = pytest.mark.django_db


def step(kind="draft", **data):
    return {"key": kind, "name": kind.capitalize(), "kind": kind, **data}


def test_catalog_and_templates(staff_api):
    response = staff_api.get("/workflows/step-kinds")
    assert response.status_code == 200
    kinds = {item["kind"]: item for item in response.json()}
    assert list(kinds) == ["research", "draft", "rewrite", "image", "review", "approval", "publish"]
    assert kinds["publish"]["terminal"] and not kinds["image"]["needs_agent"]
    assert kinds["approval"]["label"] == "Aprovação manual"
    assert not kinds["approval"]["needs_agent"] and kinds["approval"]["needs_article"]
    approval_fields = {field["name"]: field for field in kinds["approval"]["config_fields"]}
    assert approval_fields["timeout_hours"]["default"] is None
    assert (approval_fields["timeout_hours"]["min"], approval_fields["timeout_hours"]["max"]) == (1, 720)
    assert approval_fields["on_timeout"]["default"] == "review"
    assert approval_fields["on_timeout"]["options"] == ["approve", "review"]
    assert kinds["review"]["config_fields"][0]["default"] == 80
    assert kinds["draft"]["config_fields"][0]["default"] is None
    complete, simple, human, refresh = staff_api.get("/workflows/templates").json()
    assert (complete["name"], simple["name"], human["name"]) == (
        "Fluxo completo", "Rascunho revisado", "Revisado por humano",
    )
    steps = complete["workflow"]["steps"]
    assert [item["kind"] for item in steps] == [
        "research", "draft", "rewrite", "image", "review", "publish",
    ]
    assert steps[2]["config"]["max_visits"] == 2
    assert steps[4]["transitions"] == [
        {"when": {"var": "score", "op": ">=", "value": 80}, "goto": "publicar"},
        {"when": None, "goto": "apelativo"},
    ]
    assert simple["workflow"]["steps"][2]["transitions"][1]["goto"] == "end"
    assert all(item["agent_id"] is None for item in steps)

    human_steps = human["workflow"]["steps"]
    assert [item["kind"] for item in human_steps] == [
        "research", "draft", "review", "rewrite", "approval", "publish",
    ]
    approval = next(item for item in human_steps if item["kind"] == "approval")
    assert approval["agent_id"] is None
    assert approval["config"] == {"timeout_hours": 48, "on_timeout": "review"}
    assert approval["transitions"] == [
        {"when": {"var": "approved", "op": "==", "value": True}, "goto": "publicar"},
        {"when": {"var": "approved", "op": "==", "value": False}, "goto": "reescrita"},
    ]


def test_shared_workflow_crud_and_snapshot(staff, staff_api, api_as, user_factory, agent_factory):
    agent = agent_factory()
    response = staff_api.post("/workflows", {"name": "  Fluxo  padrão ", "steps": [step(agent_id=agent.pk)]})
    assert response.status_code == 201, response.content
    saved = response.json()
    assert saved["name"] == "Fluxo padrão" and saved["problems"] == []
    assert saved["created_by"] == {"id": staff.pk, "name": staff.name}
    assert saved["steps"][0]["agent"]["id"] == agent.pk
    assert saved["steps"][0]["position"] == 0
    other = api_as(user_factory(is_staff=True))
    ref = f"/workflows/{saved['id']}"
    assert other.get(ref).json() == saved
    listing = other.get("/workflows").json()[0]
    assert "steps" not in listing and listing["step_count"] == 1 and listing["kinds"] == ["draft"]

    response = other.post(f"{ref}/runs", {})
    assert response.status_code == 201, response.content
    run = response.json()
    assert run["workflow_steps"] == saved["steps"] and run["final_score"] is None
    updated = other.patch(ref, {"steps": [step("image")]})
    assert updated.status_code == 200, updated.content
    assert updated.json()["steps"][0]["kind"] == "image"
    assert updated.json()["last_run"]["id"] == run["id"]
    run_ref = f"/workflow-runs/{run['id']}"
    assert staff_api.get(run_ref).json()["workflow_steps"] == saved["steps"]

    assert run_workflow_tick() == 1
    finished = staff_api.get(run_ref).json()
    assert finished["outcome"] == "review" and finished["article"]["status"] == "review"
    assert finished["steps"][0]["output"]["article"]["title"] == "Artigo gerado"
    assert other.get("/workflow-runs", {"workflow_id": saved["id"], "status": "succeeded", "page": 1}).json()[
        "count"
    ] == 1
    assert other.delete(ref).status_code == 204
    assert other.get(ref).json()["code"] == "workflow_not_found"
    assert other.get(run_ref).json()["code"] == "workflow_run_not_found"


def test_deleted_agent_is_a_workflow_problem(staff_api, workflow_factory):
    workflow = workflow_factory(("draft",))
    workflow.steps.get().agent.delete()
    ref = f"/workflows/{workflow.pk}"
    data = staff_api.get(ref).json()
    assert data["steps"][0]["agent"] is None
    assert data["problems"][0]["code"] == "step_agent_required"
    assert data["problems"][0]["step_key"] == "draft"
    response = staff_api.post(f"{ref}/runs", {})
    assert response.status_code == 422 and response.json()["field"] == "steps.0.agent_id"


@pytest.mark.parametrize(("steps", "code", "field"), [
    ([], "workflow_needs_steps", "steps"),
    ([step("image")] * 13, "workflow_needs_steps", "steps"),
    ([step("image", key="not-valid")], "step_key_invalid", "steps.0.key"),
    ([step("image"), step("image")], "step_key_duplicate", "steps.1.key"),
    ([step()], "step_agent_required", "steps.0.agent_id"),
    ([step(agent_id=100000)], "step_agent_not_found", "steps.0.agent_id"),
    ([step("image", config={"size": "256x256"})], "invalid_step_config", "steps.0.config"),
    ([step("image", config={"max_visits": True})], "invalid_step_config", "steps.0.config"),
    ([step("image", config=[])], "invalid_step_config", "steps.0.config"),
    ([step("approval", config={"timeout_hours": 0})], "invalid_step_config", "steps.0.config"),
    ([step("approval", config={"timeout_hours": 721})], "invalid_step_config", "steps.0.config"),
    ([step("approval", config={"timeout_hours": True})], "invalid_step_config", "steps.0.config"),
    ([step("approval", config={"timeout_hours": "48"})], "invalid_step_config", "steps.0.config"),
    ([step("approval", config={"on_timeout": "publish"})], "invalid_step_config", "steps.0.config"),
    ([step("image", transitions=[{"when": None, "goto": "absent"}])],
     "transition_target_invalid", "steps.0.transitions"),
    ([step("image", transitions=[{"when": {"var": "score", "op": ">=", "value": True}, "goto": "end"}])],
     "transition_condition_invalid", "steps.0.transitions"),
])
def test_step_validation(staff_api, steps, code, field):
    res = staff_api.post("/workflows", {"name": "Fluxo", "steps": steps})
    assert res.status_code == 422
    assert (res.json()["code"], res.json()["field"]) == (code, field)


def test_approval_step_rejects_agent(staff_api, agent_factory):
    agent = agent_factory()
    res = staff_api.post("/workflows", {"name": "Fluxo", "steps": [step("approval", agent_id=agent.pk)]})
    assert res.status_code == 422
    assert (res.json()["code"], res.json()["field"]) == ("step_agent_not_allowed", "steps.0.agent_id")


@pytest.mark.parametrize("config", [
    {}, {"timeout_hours": None}, {"timeout_hours": 1, "on_timeout": "approve"},
    {"timeout_hours": 720, "on_timeout": "review"},
])
def test_approval_step_accepts_valid_config(staff_api, config):
    res = staff_api.post("/workflows", {"name": "Fluxo", "steps": [step("approval", config=config)]})
    assert res.status_code == 201, res.content


@pytest.mark.parametrize(("data", "code"), [
    ({"cron_expression": "amanhã"}, "invalid_cron"),
    ({"cron_expression": "* * * * *"}, "cron_interval_too_short"),
    ({"cron_expression": "0 9 * * *"}, "recurring_needs_topics"),
])
def test_cron_validation(staff_api, data, code):
    response = staff_api.post("/workflows", {"name": "Fluxo", "steps": [step("image")], **data})
    assert response.status_code == 422
    assert (response.json()["code"], response.json()["field"]) == (code, "cron_expression")


def test_name_conflict_and_inactive_workflow(staff_api, workflow_factory):
    workflow = workflow_factory(is_active=False)
    response = staff_api.post("/workflows", {"name": "FLUXO", "steps": [step("image")]})
    assert response.status_code == 422 and response.json()["code"] == "name_conflict"
    res = staff_api.post(f"/workflows/{workflow.pk}/runs", {})
    assert res.status_code == 422 and res.json()["code"] == "workflow_inactive"


def test_run_schedule_cancel_retry_and_conflicts(staff_api, workflow_factory):
    workflow = workflow_factory(("research",))
    response = staff_api.post(f"/workflows/{workflow.pk}/runs", {
        "scheduled_for": (timezone.now() + timedelta(hours=1)).isoformat(), "topic": "  Uma  pauta ",
    })
    assert response.status_code == 201, response.content
    run = response.json()
    assert (run["trigger"], run["topic"]) == ("scheduled", "Uma pauta")
    assert run_workflow_tick() == 0
    ref = f"/workflow-runs/{run['id']}"
    retry = staff_api.post(f"{ref}/retry")
    assert retry.status_code == 409 and retry.json()["code"] == "run_not_retryable"
    assert staff_api.post(f"{ref}/cancel").json()["status"] == "cancelled"
    cancel = staff_api.post(f"{ref}/cancel")
    assert cancel.status_code == 409 and cancel.json()["code"] == "run_not_cancellable"
    retried = staff_api.post(f"{ref}/retry").json()
    assert (retried["scheduled_for"], retried["status"]) == (run["scheduled_for"], "pending")


@pytest.mark.parametrize(("method", "path", "data"), [
    ("get", "/workflows", None), ("get", "/workflows/step-kinds", None),
    ("get", "/workflows/templates", None), ("post", "/workflows", {"name": "Fluxo", "steps": []}),
    ("get", "/workflows/1", None), ("patch", "/workflows/1", {"name": "Fluxo"}),
    ("delete", "/workflows/1", None), ("post", "/workflows/1/runs", {}),
    ("get", "/workflow-runs", None), ("get", "/workflow-runs/1", None),
    ("post", "/workflow-runs/1/cancel", {}), ("post", "/workflow-runs/1/retry", {}),
    ("post", "/workflow-runs/1/cover", {}),
    ("post", "/workflows/runs/1/approval", {"action": "approve"}),
    ("get", "/review-queue", None), ("get", "/review-queue/count", None),
])
def test_all_routes_are_staff_only(api, reader_api, method, path, data):
    args = (path,) if data is None else (path, data)
    assert getattr(api, method)(*args).status_code == 401
    assert getattr(reader_api, method)(*args).status_code == 403


def test_queue_cover(staff_api, staff, workflow_factory, credential_factory):
    workflow = workflow_factory(("draft", "approval"))
    run = staff_api.post(f"/workflows/{workflow.pk}/runs", {}).json()
    ref = f"/workflow-runs/{run['id']}"
    url = f"{ref}/cover"
    assert run["cover_image_url"] is None and run["cover_job"] is None
    assert staff_api.post(url, {}).status_code == 409
    run_workflow_tick()
    run_workflow_tick()
    response = staff_api.post(url, {})
    assert response.status_code == 400 and "OpenAI" in response.json()["detail"]
    credential_factory(staff, "openai")
    assert staff_api.post(url, {"prompt": "a" * 1001}).status_code == 422
    response = staff_api.post(url, {"prompt": "Mais luz"})
    assert response.status_code == 202
    job = response.json()["cover_job"]
    assert job["requested_at"]
    assert job == {
        "status": "pending", "prompt": "Mais luz", "error": "",
        "requested_at": job["requested_at"], "finished_at": None,
    }
    assert staff_api.get(ref).json()["cover_job"] == job
    assert staff_api.post(url, {}).status_code == 409
    claim_cover_job(timezone.now())
    assert staff_api.get(ref).json()["cover_job"] == {**job, "status": "running"}
    assert staff_api.post(url, {}).status_code == 409
