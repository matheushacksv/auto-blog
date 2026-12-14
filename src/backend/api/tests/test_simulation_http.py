import pytest

from apps.articles.models import Article
from apps.workflows.models import Workflow, WorkflowRun

pytestmark = pytest.mark.django_db


def step(key, kind, *, agent=None, config=None, transitions=None):
    return {
        "key": key, "name": key.capitalize(), "kind": kind, "agent_id": agent.pk if agent else None,
        "config": config or {}, "transitions": transitions or [],
    }


def flow(agent):
    return [
        step("rascunho", "draft", agent=agent),
        step("revisao", "review", agent=agent, transitions=[
            {"when": {"var": "score", "op": ">=", "value": 80}, "goto": "publicar"},
            {"when": None, "goto": "rascunho"},
        ]),
        step("publicar", "publish"),
    ]


def test_requires_staff(api, reader_api):
    body = {"steps": [step("publicar", "publish")]}
    assert api.post("/workflows/simulate", body).status_code == 401
    assert reader_api.post("/workflows/simulate", body).status_code == 403
    assert reader_api.post("/workflows/1/simulate", {}).status_code == 403


def test_simulate_unsaved(staff_api, agent_factory):
    agent = agent_factory()
    response = staff_api.post("/workflows/simulate", {
        "steps": flow(agent), "mode": "new", "scenario": {"review_scores": [62, 86]},
    })
    assert response.status_code == 200, response.content
    data = response.json()
    assert set(data) == {"valid", "problems", "path", "outcome", "summary", "warnings"}
    assert data["valid"] is True and data["outcome"] == "published"
    assert [item["step_key"] for item in data["path"]] == ["rascunho", "revisao", "rascunho", "revisao", "publicar"]
    assert set(data["path"][1]) == {"index", "step_key", "step_name", "kind", "visit", "vars", "decision", "next", "reason"}
    assert data["path"][1]["reason"] == "nota 62 < 80 → Rascunho"
    assert not Workflow.objects.exists() and not WorkflowRun.objects.exists() and not Article.objects.exists()


def test_default_scenario(staff_api, agent_factory):
    data = staff_api.post("/workflows/simulate", {"steps": flow(agent_factory())}).json()
    assert data["outcome"] == "published" and data["path"][1]["vars"]["score"] == 85


def test_simulate_saved(staff_api, agent_factory):
    agent = agent_factory()
    workflow = staff_api.post("/workflows", {"name": "Fluxo", "steps": flow(agent)}).json()
    response = staff_api.post(f"/workflows/{workflow['id']}/simulate", {"scenario": {"review_scores": [50]}})
    assert response.status_code == 200, response.content
    data = response.json()
    assert data["outcome"] == "review" and len(data["path"]) == 6
    assert any("limite de visitas" in warning for warning in data["warnings"])
    assert staff_api.post("/workflows/9999/simulate", {}).status_code == 404
    assert staff_api.post(f"/workflows/{workflow['id']}/simulate", {}).status_code == 200


def test_unsaved_with_problems_and_validation(staff_api, agent_factory):
    response = staff_api.post("/workflows/simulate", {"steps": [step("rascunho", "draft"), step("publicar", "publish")]})
    assert response.status_code == 200
    assert response.json()["valid"] is False
    assert response.json()["problems"][0] == {
        "code": "step_agent_required", "step_key": "rascunho", "message": "A etapa precisa de um agente.",
    }
    for scenario in ({"review_scores": [101]}, {"approvals": ["maybe"]}, {"penalties": -1}):
        bad = staff_api.post("/workflows/simulate", {"steps": [step("publicar", "publish")], "scenario": scenario})
        assert bad.status_code == 422


def test_refresh_mode_flag(staff_api, agent_factory):
    steps = [step("rascunho", "draft", agent=agent_factory()), step("publicar", "publish", config={"status": "draft"})]
    assert staff_api.post("/workflows/simulate", {"steps": steps, "mode": "refresh"}).json()["outcome"] == "review"
