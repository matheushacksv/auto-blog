import pytest

pytestmark = pytest.mark.django_db


def test_summary_shape(staff_api, article_factory, agent_factory, job_factory):
    article_factory("Gerado")
    job_factory(agent_factory("Redator"), topic="Django")
    res = staff_api.get("/admin/summary")
    assert res.status_code == 200, res.content
    body = res.json()
    assert set(body) == {
        "articles", "testimonials", "agents", "jobs", "next_runs", "recent_jobs", "credentials",
        "paused_agents", "paused_workflows",
    }
    assert body["articles"]["published"] == 1
    assert body["jobs"]["pending"] == 1
    job = body["recent_jobs"][0]
    assert set(job) == {"id", "agent_id", "agent_name", "status", "topic", "article", "error", "created_at", "finished_at"}
    assert job["agent_name"] == "Redator" and job["article"] is None


def test_summary_permissions(api, reader_api):
    assert api.get("/admin/summary").status_code == 401
    assert reader_api.get("/admin/summary").status_code == 403
