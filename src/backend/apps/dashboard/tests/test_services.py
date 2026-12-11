from datetime import timedelta

import pytest
from django.utils import timezone

from apps.agents.models import GenerationJob
from apps.articles.models import Article
from apps.dashboard import services
from core.exceptions import NotAllowed

pytestmark = pytest.mark.django_db
S = GenerationJob.Status


def test_requires_staff(reader):
    with pytest.raises(NotAllowed):
        services.admin_summary_service(reader)


def test_empty_summary(staff):
    data = services.admin_summary_service(staff)
    assert data["articles"] == {"draft": 0, "review": 0, "published": 0, "archived": 0, "scheduled": 0}
    assert data["testimonials"] == {"draft": 0, "published": 0}
    assert data["agents"] == {"total": 0, "active": 0, "scheduled": 0}
    assert data["jobs"] == {"pending": 0, "running": 0, "failed_last_7d": 0, "succeeded_last_7d": 0}
    assert data["next_runs"] == [] and data["recent_jobs"] == []
    assert data["credentials"] == [{"provider": "anthropic", "configured": False}, {"provider": "openai", "configured": False}]


def test_article_and_testimonial_counts(staff, article_factory, testimonial_factory):
    article_factory(published=True)
    article_factory(published=True, published_at=timezone.now() + timedelta(days=2))
    article_factory(published=False)
    article_factory(published=False, status=Article.Status.REVIEW)
    article_factory(published=False, status=Article.Status.ARCHIVED)
    testimonial_factory(published=True)
    testimonial_factory(published=False)
    data = services.admin_summary_service(staff)
    assert data["articles"] == {"draft": 1, "review": 1, "published": 2, "archived": 1, "scheduled": 1}
    assert data["testimonials"] == {"draft": 1, "published": 1}


def test_agents_next_runs_and_credentials(staff, agent_factory):
    now = timezone.now()
    agent_factory("Tarde", cron_expression="0 9 * * *", next_run_at=now + timedelta(days=2))
    agent_factory("Cedo", cron_expression="0 9 * * *", next_run_at=now + timedelta(hours=1))
    agent_factory("Manual")
    agent_factory("Inativo", is_active=False, cron_expression="0 9 * * *", next_run_at=now + timedelta(minutes=1))
    data = services.admin_summary_service(staff)
    assert data["agents"] == {"total": 4, "active": 3, "scheduled": 2}
    assert [r["agent_name"] for r in data["next_runs"]] == ["Cedo", "Tarde"]
    assert {"provider": "anthropic", "configured": True} in data["credentials"]
    assert {"provider": "openai", "configured": False} in data["credentials"]


def test_next_runs_limited_to_five(staff, agent_factory):
    for i in range(7):
        agent_factory(f"A{i}", cron_expression="0 9 * * *", next_run_at=timezone.now() + timedelta(hours=i + 1))
    assert len(services.admin_summary_service(staff)["next_runs"]) == 5


def test_job_counts_and_recent(staff, agent_factory, job_factory, article_factory):
    agent = agent_factory("Redator")
    old = timezone.now() - timedelta(days=10)
    job_factory(agent, status=S.PENDING)
    job_factory(agent, status=S.RUNNING)
    job_factory(agent, status=S.FAILED, error="boom", finished_at=timezone.now())
    job_factory(agent, status=S.SUCCEEDED, article=article_factory("Gerado"))
    stale = job_factory(agent, status=S.FAILED)
    GenerationJob.objects.filter(pk=stale.pk).update(created_at=old)
    data = services.admin_summary_service(staff)
    assert data["jobs"] == {"pending": 1, "running": 1, "failed_last_7d": 1, "succeeded_last_7d": 1}
    recent = data["recent_jobs"]
    assert len(recent) == 5 and recent[-1].pk == stale.pk  # mais antigo por último
    assert recent[0].agent.name == "Redator"


def test_recent_jobs_limited_to_eight(staff, job_factory, agent_factory):
    agent = agent_factory()
    for _ in range(10):
        job_factory(agent)
    assert len(services.admin_summary_service(staff)["recent_jobs"]) == 8


def test_staff_summary_includes_shared_agents_jobs_and_credentials(staff, user_factory, agent_factory, job_factory):
    agent = agent_factory("Do outro", created_by=user_factory(is_staff=True))
    job_factory(agent=agent)
    other = user_factory(is_staff=True)
    data = services.admin_summary_service(other)
    assert data["agents"]["total"] == 1 and data["jobs"]["pending"] == 1
    assert {"provider": "anthropic", "configured": True} in data["credentials"]
