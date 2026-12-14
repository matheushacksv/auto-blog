from datetime import timedelta

import pytest
from django.utils import timezone

from apps.agents.models import GenerationJob, WritingAgent

pytestmark = pytest.mark.django_db

PAYLOAD = {
    "name": "Redator Python",
    "instructions": "Escreva tutoriais práticos.",
    "topics": ["Django", "FastAPI"],
}


def iso(dt):
    return dt.isoformat()


class TestAgentsCrud:
    def test_agent_restricted_to_workflows_preserves_pending_jobs(self, staff_api, agent_factory):
        from django.utils import timezone
        from apps.agents.models import GenerationJob
        from apps.agents.services import claim_next_job, enqueue_recurring_jobs

        agent = agent_factory(cron_expression="0 9 * * 1")
        pending = GenerationJob.objects.create(agent=agent, scheduled_for=timezone.now(), status="pending")
        result = staff_api.patch(f"/agents/{agent.pk}", {"flow_only": True})
        assert result.status_code == 200 and result.json()["flow_only"] is True
        assert result.json()["next_run_at"] is None
        assert staff_api.post(f"/agents/{agent.pk}/jobs", {"topic": "Tema"}).json()["code"] == "agent_flow_only"
        assert claim_next_job() is None
        assert enqueue_recurring_jobs() == 0
        pending.refresh_from_db()
        assert pending.status == "pending"
        assert staff_api.patch(f"/agents/{agent.pk}", {"flow_only": False}).status_code == 200
        assert claim_next_job().pk == pending.pk
    def test_create_and_get(self, staff_api, category_factory):
        cat = category_factory("Python")
        res = staff_api.post("/agents", {**PAYLOAD, "category_id": cat.pk, "cron_expression": "0 9 * * 1"})
        assert res.status_code == 201, res.content
        body = res.json()
        assert body["category"]["slug"] == "python"
        assert body["model"] == "claude-opus-5-5"
        assert body["publish_mode"] == "review"
        assert body["next_run_at"] is not None

        got = staff_api.get(f"/agents/{body['id']}")
        assert got.status_code == 200 and got.json() == body

    def test_lists_all_staff_agents(self, api_as, staff_api, user_factory, agent_factory):
        agent_factory("meu")
        other = api_as(user_factory(is_staff=True))
        other.post("/agents", {**PAYLOAD, "name": "dele"})
        assert [a["name"] for a in staff_api.get("/agents").json()] == ["dele", "meu"]
        assert [a["name"] for a in other.get("/agents").json()] == ["dele", "meu"]

    def test_permissions(self, api, reader_api, agent_factory):
        agent = agent_factory()
        assert api.get("/agents").status_code == 401
        assert reader_api.get("/agents").status_code == 403
        assert reader_api.post("/agents", PAYLOAD).status_code == 403
        assert reader_api.get(f"/agents/{agent.pk}").status_code == 403

    def test_other_staff_can_manage_agent(self, api_as, user_factory, agent_factory):
        agent = agent_factory()
        other = api_as(user_factory(is_staff=True))
        assert other.get(f"/agents/{agent.pk}").json()["created_by"]["id"] == agent.created_by_id
        assert other.patch(f"/agents/{agent.pk}", {"name": "x"}).status_code == 200
        assert other.delete(f"/agents/{agent.pk}").status_code == 204

    @pytest.mark.parametrize(
        "payload",
        [
            {"name": ""},
            {"instructions": "   "},
            {"model": "gpt-5"},
            {"target_words": 100},
            {"cron_expression": "* * * * *"},
            {"cron_expression": "amanhã"},
            {"topics": [], "cron_expression": "0 9 * * *"},
        ],
        ids=["empty-name", "blank-instructions", "bad-model", "few-words", "too-frequent", "bad-cron", "cron-no-topics"],
    )
    def test_validation(self, staff_api, payload):
        assert staff_api.post("/agents", {**PAYLOAD, **payload}).status_code == 422
        assert not WritingAgent.objects.exists()

    def test_duplicate_name_is_409(self, staff_api):
        staff_api.post("/agents", PAYLOAD)
        assert staff_api.post("/agents", {**PAYLOAD, "name": "redator python"}).status_code == 409

    def test_patch(self, staff_api, agent_factory):
        agent = agent_factory()
        res = staff_api.patch(f"/agents/{agent.pk}", {"effort": "xhigh", "cron_expression": "0 8 * * *"})
        assert res.status_code == 200, res.content
        assert res.json()["effort"] == "xhigh"
        assert res.json()["next_run_at"] is not None
        assert res.json()["instructions"] == agent.instructions

        paused = staff_api.patch(f"/agents/{agent.pk}", {"is_active": False}).json()
        assert paused["next_run_at"] is None

    @pytest.mark.parametrize("payload", [{}, {"name": None}, {"cron_expression": "* * * * *"}])
    def test_invalid_patch(self, staff_api, agent_factory, payload):
        assert staff_api.patch(f"/agents/{agent_factory().pk}", payload).status_code == 422

    def test_delete(self, staff_api, agent_factory):
        agent = agent_factory()
        assert staff_api.delete(f"/agents/{agent.pk}").status_code == 204
        assert staff_api.get(f"/agents/{agent.pk}").status_code == 404


def test_providers_catalog(staff_api, reader_api, credential_factory, staff):
    credential_factory(staff, "anthropic")
    res = staff_api.get("/agents/providers")
    assert res.status_code == 200
    body = {p["provider"]: p for p in res.json()}
    assert body["anthropic"]["has_credential"] and not body["openai"]["has_credential"]
    assert reader_api.get("/agents/providers").status_code == 403


def test_create_openai_agent(staff_api):
    res = staff_api.post("/agents", {**PAYLOAD, "provider": "openai"})
    assert res.status_code == 201, res.content
    assert (res.json()["provider"], res.json()["model"]) == ("openai", "gpt-5.4")
    assert staff_api.post("/agents", {**PAYLOAD, "name": "x", "provider": "openai", "model": "claude-opus-5-5"}).status_code == 422


class TestJobsHttp:
    def test_job_without_credential_is_422(self, staff_api, agent_factory):
        agent = agent_factory(with_credential=False)
        res = staff_api.post(f"/agents/{agent.pk}/jobs", {})
        assert res.status_code == 422
        assert res.json() == {
        "detail": "no API key configured for provider 'anthropic'",
        "code": "credential_missing",
        "field": "provider",
    }

    def test_full_flow_from_credential_to_article(self, staff_api, api, fake_writer):
        from apps.agents.services import run_worker_tick

        key = "sk-proj-" + "q" * 40
        assert staff_api.post("/credentials", {"provider": "openai", "api_key": key}).status_code == 201
        agent = staff_api.post("/agents", {**PAYLOAD, "provider": "openai", "publish_mode": "publish"}).json()
        job = staff_api.post(f"/agents/{agent['id']}/jobs", {"topic": "Async no Django"}).json()

        run_worker_tick()

        assert staff_api.get(f"/jobs/{job['id']}").json()["status"] == "succeeded"
        brief = fake_writer.briefs[0]
        assert (brief.provider, brief.model, brief.api_key) == ("openai", "gpt-5.4", key)
        assert api.get("/articles").json()["count"] == 1

    def test_run_now_then_worker_generates_article(self, staff_api, api, agent_factory, fake_writer):
        from apps.agents.services import run_worker_tick

        agent = agent_factory(publish_mode="publish")
        res = staff_api.post(f"/agents/{agent.pk}/jobs", {"topic": "Novidades do Django"})
        assert res.status_code == 201, res.content
        job = res.json()
        assert (job["status"], job["trigger"], job["article"]) == ("pending", "manual", None)

        run_worker_tick()

        done = staff_api.get(f"/jobs/{job['id']}").json()
        assert done["status"] == "succeeded"
        assert done["article"]["status"] == "published"
        assert done["input_tokens"] == 1000 and done["model_used"] == "claude-opus-5-5"
        assert fake_writer.briefs[0].topic == "Novidades do Django"

        public = api.get(f"/articles/{done['article']['slug']}").json()
        assert public["origin"] == "ai"
        assert public["sources"] == ["https://docs.djangoproject.com/"]

    def test_review_mode_keeps_article_private(self, staff_api, api, agent_factory, fake_writer):
        from apps.agents.services import run_worker_tick

        agent = agent_factory()
        staff_api.post(f"/agents/{agent.pk}/jobs", {})
        run_worker_tick()
        assert api.get("/articles").json()["count"] == 0
        review = staff_api.get("/articles", {"status": "review"}).json()
        assert review["count"] == 1

    def test_schedule_with_publication_date(self, staff_api, agent_factory):
        agent = agent_factory(publish_mode="publish")
        when = timezone.now() + timedelta(days=1)
        res = staff_api.post(
            f"/agents/{agent.pk}/jobs",
            {"scheduled_for": iso(when), "publish_at": iso(when + timedelta(hours=2))},
        )
        assert res.status_code == 201, res.content
        assert res.json()["trigger"] == "scheduled"

    @pytest.mark.parametrize(
        "payload",
        [
            {"scheduled_for": "2020-01-01T00:00:00Z"},
            {"publish_at": "2020-01-01T00:00:00Z"},
            {"topic": "x" * 301},
        ],
        ids=["past-schedule", "past-publish", "long-topic"],
    )
    def test_invalid_job_payload(self, staff_api, agent_factory, payload):
        res = staff_api.post(f"/agents/{agent_factory(publish_mode='publish').pk}/jobs", payload)
        assert res.status_code == 422
        assert not GenerationJob.objects.exists()

    def test_publish_at_on_review_agent_is_422(self, staff_api, agent_factory):
        later = iso(timezone.now() + timedelta(days=1))
        res = staff_api.post(f"/agents/{agent_factory().pk}/jobs", {"publish_at": later})
        assert res.status_code == 422
        assert "publish_mode" in res.json()["detail"]

    def test_inactive_agent_is_422(self, staff_api, agent_factory):
        assert staff_api.post(f"/agents/{agent_factory(is_active=False).pk}/jobs", {}).status_code == 422

    def test_list_jobs_paginated_and_filtered(self, staff_api, agent_factory, job_factory):
        a, b = agent_factory(), agent_factory()
        for _ in range(3):
            job_factory(agent=a)
        job_factory(agent=b, status="failed")

        all_jobs = staff_api.get("/jobs").json()
        assert all_jobs["count"] == 4
        assert staff_api.get("/jobs", {"status": "failed"}).json()["count"] == 1
        assert staff_api.get("/jobs", {"agent_id": a.pk}).json()["count"] == 3
        assert staff_api.get("/jobs", {"status": "xpto"}).status_code == 422
        assert {j["agent_name"] for j in all_jobs["items"]} == {a.name, b.name}

    def test_cancel_and_retry(self, staff_api, job_factory):
        job = job_factory()
        res = staff_api.post(f"/jobs/{job.pk}/cancel")
        assert res.status_code == 200 and res.json()["status"] == "cancelled"
        assert staff_api.post(f"/jobs/{job.pk}/cancel").status_code == 409

        res = staff_api.post(f"/jobs/{job.pk}/retry")
        assert res.status_code == 200 and res.json()["status"] == "pending"
        assert staff_api.post(f"/jobs/{job.pk}/retry").status_code == 409

    def test_jobs_are_shared_by_staff(self, api_as, user_factory, job_factory, reader_api):
        job = job_factory()
        other = api_as(user_factory(is_staff=True))
        assert other.get(f"/jobs/{job.pk}").json()["created_by"] is None
        assert other.post(f"/jobs/{job.pk}/cancel").status_code == 200
        assert other.get("/jobs").json()["count"] == 1
        assert reader_api.get("/jobs").status_code == 403

    def test_unknown_job_and_agent(self, staff_api):
        assert staff_api.get("/jobs/999").status_code == 404
        assert staff_api.post("/agents/999/jobs", {}).status_code == 404
