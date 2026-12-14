import logging
from datetime import timedelta

import pytest
from django.utils import timezone

from apps.agents import services
from apps.agents.models import GenerationJob, WritingAgent
from apps.agents.writer import TransientWriterError, WriterError
from apps.articles.models import Article
from conftest import FakeWriter
from core.exceptions import Conflict, InvalidData, NotAllowed, NotFound

pytestmark = pytest.mark.django_db
S = GenerationJob.Status


def agent_data(**kw):
    return {"name": "Redator", "instructions": "Escreva bem.", "topics": ["Django"], **kw}


# ---------- CRUD de agentes ----------


class TestAgentCrud:
    def test_create(self, staff, category_factory):
        cat = category_factory()
        agent = services.create_agent_service(staff, **agent_data(category_id=cat.pk))
        assert agent.created_by == staff and agent.category == cat
        assert agent.next_run_at is None

    def test_create_requires_staff(self, reader):
        with pytest.raises(NotAllowed):
            services.create_agent_service(reader, **agent_data())

    def test_create_with_cron_schedules_next_run(self, staff):
        agent = services.create_agent_service(staff, **agent_data(cron_expression="0 9 * * *"))
        assert agent.next_run_at > timezone.now()
        assert timezone.localtime(agent.next_run_at).hour == 9

    def test_inactive_agent_has_no_next_run(self, staff):
        agent = services.create_agent_service(staff, **agent_data(cron_expression="0 9 * * *", is_active=False))
        assert agent.next_run_at is None

    def test_name_unique_globally_case_insensitive(self, staff, user_factory):
        services.create_agent_service(staff, **agent_data())
        with pytest.raises(Conflict):
            services.create_agent_service(staff, **agent_data(name="REDATOR"))
        other = user_factory(is_staff=True)
        with pytest.raises(Conflict):
            services.create_agent_service(other, **agent_data())

    def test_unknown_category(self, staff):
        with pytest.raises(InvalidData):
            services.create_agent_service(staff, **agent_data(category_id=999))

    def test_staff_share_agents(self, staff, user_factory, agent_factory):
        mine = agent_factory()
        other_staff = user_factory(is_staff=True)
        assert list(services.list_agents_service(other_staff)) == [mine]
        assert services.get_agent_service(other_staff, mine.pk) == mine
        root = user_factory(is_staff=True, is_superuser=True)
        assert services.get_agent_service(root, mine.pk) == mine

    def test_update_cron_recalculates_next_run(self, staff, agent_factory):
        agent = agent_factory()
        updated = services.update_agent_service(staff, agent.pk, cron_expression="0 9 * * *")
        assert updated.next_run_at is not None
        updated = services.update_agent_service(staff, agent.pk, is_active=False)
        assert updated.next_run_at is None
        updated = services.update_agent_service(staff, agent.pk, is_active=True)
        assert updated.next_run_at is not None
        assert services.update_agent_service(staff, agent.pk, cron_expression="").next_run_at is None

    def test_update_unrelated_field_keeps_next_run(self, staff, agent_factory):
        agent = services.create_agent_service(staff, **agent_data(cron_expression="0 9 * * *"))
        before = agent.next_run_at
        assert services.update_agent_service(staff, agent.pk, description="x").next_run_at == before

    def test_update_cron_requires_topics(self, staff, agent_factory):
        agent = agent_factory(topics=[])
        with pytest.raises(InvalidData, match="need at least one topic"):
            services.update_agent_service(staff, agent.pk, cron_expression="0 9 * * *")
        cron_agent = services.create_agent_service(staff, **agent_data(name="b", cron_expression="0 9 * * *"))
        with pytest.raises(InvalidData):
            services.update_agent_service(staff, cron_agent.pk, topics=[])

    def test_switch_provider_resets_incompatible_model(self, staff, agent_factory):
        agent = agent_factory(model="claude-sonnet-5-5")
        updated = services.update_agent_service(staff, agent.pk, provider="openai")
        assert (updated.provider, updated.model) == ("openai", "gpt-5.4")

    def test_switch_provider_with_model(self, staff, agent_factory):
        agent = agent_factory()
        updated = services.update_agent_service(staff, agent.pk, provider="openai", model="gpt-5.4-mini")
        assert updated.model == "gpt-5.4-mini"

    def test_model_must_match_current_provider(self, staff, agent_factory):
        agent = agent_factory()
        with pytest.raises(InvalidData, match="not a valid anthropic model"):
            services.update_agent_service(staff, agent.pk, model="gpt-5.4")

    def test_list_providers_reports_credentials(self, staff, credential_factory):
        credential_factory(staff, "openai")
        providers = {p["provider"]: p for p in services.list_providers_service(staff)}
        assert providers["openai"]["has_credential"] is True
        assert providers["anthropic"]["has_credential"] is False
        assert providers["anthropic"]["default_model"] == "claude-opus-5-5"
        assert "gpt-5.4-mini" in providers["openai"]["models"]

    def test_list_providers_requires_staff(self, reader):
        with pytest.raises(NotAllowed):
            services.list_providers_service(reader)

    def test_update_name_conflict(self, staff, agent_factory):
        agent_factory("A")
        b = agent_factory("B")
        with pytest.raises(Conflict):
            services.update_agent_service(staff, b.pk, name="a")
        assert services.update_agent_service(staff, b.pk, name="b").name == "b"

    def test_update_category(self, staff, agent_factory, category_factory):
        agent = agent_factory(category=category_factory())
        assert services.update_agent_service(staff, agent.pk, category_id=None).category is None

    def test_delete_keeps_articles(self, staff, agent_factory, article_factory):
        agent = agent_factory()
        article = article_factory(agent=agent)
        services.delete_agent_service(staff, agent.pk)
        article.refresh_from_db()
        assert article.agent is None
        assert not WritingAgent.objects.exists()


# ---------- Jobs via API ----------


class TestCreateJob:
    def test_run_now(self, staff, agent_factory):
        job = services.create_job_service(staff, agent_factory().pk, topic="ORM")
        assert job.trigger == GenerationJob.Trigger.MANUAL
        assert job.status == S.PENDING
        assert job.scheduled_for <= timezone.now()
        assert job.created_by == staff

    def test_schedule(self, staff, agent_factory):
        when = timezone.now() + timedelta(days=1)
        job = services.create_job_service(staff, agent_factory().pk, scheduled_for=when)
        assert (job.trigger, job.scheduled_for) == (GenerationJob.Trigger.SCHEDULED, when)

    def test_inactive_agent(self, staff, agent_factory):
        with pytest.raises(InvalidData, match="inactive"):
            services.create_job_service(staff, agent_factory(is_active=False).pk)

    def test_publish_at_requires_publish_mode(self, staff, agent_factory):
        later = timezone.now() + timedelta(days=2)
        with pytest.raises(InvalidData, match="publish_mode"):
            services.create_job_service(staff, agent_factory().pk, publish_at=later)
        job = services.create_job_service(staff, agent_factory(publish_mode="publish").pk, publish_at=later)
        assert job.publish_at == later

    def test_topic_required_without_agent_topics(self, staff, agent_factory):
        agent = agent_factory(topics=[])
        with pytest.raises(InvalidData, match="topic is required"):
            services.create_job_service(staff, agent.pk)
        assert services.create_job_service(staff, agent.pk, topic="X").topic == "X"

    def test_requires_shared_credential_for_provider(self, staff, agent_factory, credential_factory):
        agent = agent_factory(provider="openai", model="gpt-5.4", with_credential=False)
        credential_factory(staff, "anthropic")  # chave de outro provedor não serve
        with pytest.raises(InvalidData, match="no API key configured for provider 'openai'"):
            services.create_job_service(staff, agent.pk)
        credential_factory(staff, "openai")
        assert services.create_job_service(staff, agent.pk).status == S.PENDING

    def test_superuser_job_uses_shared_credential(self, agent_factory, user_factory):
        root = user_factory(is_staff=True, is_superuser=True)
        job = services.create_job_service(root, agent_factory().pk)
        assert job.created_by == root

    def test_can_run_agent_created_by_other_staff(self, agent_factory, user_factory):
        staff = user_factory(is_staff=True)
        agent = agent_factory()
        job = services.create_job_service(staff, agent.pk)
        assert job.created_by == staff and job.agent == agent


class TestCancelRetry:
    def test_cancel_pending(self, staff, job_factory):
        job = services.cancel_job_service(staff, job_factory().pk)
        assert job.status == S.CANCELLED and job.finished_at

    @pytest.mark.parametrize("status", [S.RUNNING, S.SUCCEEDED, S.FAILED, S.CANCELLED])
    def test_cancel_non_pending(self, staff, job_factory, status):
        with pytest.raises(Conflict):
            services.cancel_job_service(staff, job_factory(status=status).pk)

    @pytest.mark.parametrize("status", [S.FAILED, S.CANCELLED])
    def test_retry(self, staff, job_factory, status):
        job = job_factory(status=status, attempts=3, error="boom", scheduled_for=timezone.now() - timedelta(days=1))
        job = services.retry_job_service(staff, job.pk)
        assert (job.status, job.attempts, job.error) == (S.PENDING, 0, "")
        assert job.scheduled_for > timezone.now() - timedelta(minutes=1)

    def test_retry_drops_expired_publish_at(self, staff, job_factory):
        job = job_factory(status=S.FAILED, publish_at=timezone.now() - timedelta(hours=1))
        assert services.retry_job_service(staff, job.pk).publish_at is None

    @pytest.mark.parametrize("status", [S.PENDING, S.RUNNING, S.SUCCEEDED])
    def test_retry_invalid_status(self, staff, job_factory, status):
        with pytest.raises(Conflict):
            services.retry_job_service(staff, job_factory(status=status).pk)

    def test_list_filters_and_shared_access(self, staff, job_factory, agent_factory, user_factory):
        a, b = agent_factory(), agent_factory()
        job_factory(agent=a)
        job_factory(agent=b, status=S.FAILED)
        assert services.list_jobs_service(staff).count() == 2
        assert services.list_jobs_service(staff, status="failed").get().agent == b
        assert services.list_jobs_service(staff, agent_id=a.pk).get().agent == a
        assert services.list_jobs_service(user_factory(is_staff=True)).count() == 2


# ---------- Worker ----------


class TestEnqueueRecurring:
    def test_creates_job_and_advances_schedule(self, agent_factory):
        past = timezone.now() - timedelta(minutes=5)
        agent = agent_factory(cron_expression="0 9 * * *", next_run_at=past)
        assert services.enqueue_recurring_jobs() == 1
        job = GenerationJob.objects.get()
        assert (job.trigger, job.scheduled_for, job.topic) == (GenerationJob.Trigger.RECURRING, past, "")
        agent.refresh_from_db()
        assert agent.next_run_at > timezone.now()

    def test_missed_runs_produce_a_single_job(self, agent_factory):
        agent_factory(cron_expression="0 * * * *", next_run_at=timezone.now() - timedelta(days=3))
        services.enqueue_recurring_jobs()
        services.enqueue_recurring_jobs()
        assert GenerationJob.objects.count() == 1

    def test_ignores_inactive_future_and_non_recurring(self, agent_factory):
        past = timezone.now() - timedelta(minutes=1)
        agent_factory(cron_expression="0 9 * * *", next_run_at=past, is_active=False)
        agent_factory(cron_expression="0 9 * * *", next_run_at=timezone.now() + timedelta(hours=1))
        agent_factory(cron_expression="", next_run_at=past)
        assert services.enqueue_recurring_jobs() == 0


class TestClaim:
    def test_claims_oldest_due_job(self, job_factory):
        now = timezone.now()
        newer = job_factory(scheduled_for=now - timedelta(minutes=1))
        older = job_factory(scheduled_for=now - timedelta(minutes=10))
        job_factory(scheduled_for=now + timedelta(minutes=10))  # futuro

        claimed = services.claim_next_job()
        assert claimed == older
        assert (claimed.status, claimed.attempts) == (S.RUNNING, 1)
        assert claimed.started_at is not None
        assert services.claim_next_job() == newer
        assert services.claim_next_job() is None

    def test_skips_inactive_agents_and_non_pending(self, job_factory, agent_factory):
        job_factory(agent=agent_factory(is_active=False))
        job_factory(status=S.CANCELLED)
        assert services.claim_next_job() is None


class TestRecoverStale:
    def test_requeues_or_fails(self, job_factory, settings):
        old = timezone.now() - timedelta(minutes=settings.AGENTS_JOB_STALE_MINUTES + 1)
        requeue = job_factory(status=S.RUNNING, started_at=old, attempts=1)
        exhausted = job_factory(status=S.RUNNING, started_at=old, attempts=settings.AGENTS_JOB_MAX_ATTEMPTS)
        fresh = job_factory(status=S.RUNNING, started_at=timezone.now(), attempts=1)

        assert services.recover_stale_jobs() == 2
        for job in (requeue, exhausted, fresh):
            job.refresh_from_db()
        assert requeue.status == S.PENDING
        assert exhausted.status == S.FAILED and "worker stopped" in exhausted.error
        assert fresh.status == S.RUNNING


class TestBuildBrief:
    def test_maps_agent_and_job(self, agent_factory, job_factory, category_factory):
        agent = agent_factory(
            name="Redator", category=category_factory("Python"), model="claude-sonnet-5-5", effort="low",
            target_words=800, use_web_search=True, language="en",
        )
        brief = services.build_brief(job_factory(agent=agent, topic="ORM"))
        assert (brief.agent_name, brief.topic, brief.category) == ("Redator", "ORM", "Python")
        assert (brief.model, brief.effort, brief.target_words, brief.language) == ("claude-sonnet-5-5", "low", 800, "en")
        assert brief.use_web_search and brief.topics == ["Django", "Python"]

    def test_brief_carries_shared_api_key_and_provider(self, agent_factory, job_factory, credential_factory, staff):
        agent = agent_factory(provider="openai", model="gpt-5.4-mini", with_credential=False)
        credential_factory(staff, "openai", "sk-proj-" + "z" * 40)
        brief = services.build_brief(job_factory(agent=agent))
        assert (brief.provider, brief.model, brief.api_key) == ("openai", "gpt-5.4-mini", "sk-proj-" + "z" * 40)

    def test_empty_topic_becomes_none(self, job_factory):
        assert services.build_brief(job_factory(topic="")).topic is None

    def test_avoid_titles_from_agent_and_category(self, agent_factory, job_factory, article_factory, category_factory):
        cat = category_factory()
        agent = agent_factory(category=cat)
        article_factory("Do agente", agent=agent)
        article_factory("Da categoria", category=cat)
        article_factory("De outro lugar")
        avoid = services.build_brief(job_factory(agent=agent)).avoid_titles
        assert set(avoid) == {"Do agente", "Da categoria"}


class TestExecuteJob:
    def run(self, job, writer):
        job = services.claim_next_job() if job.status == S.PENDING else job
        return services.execute_job(job, writer)

    def test_success_creates_article_for_review(self, job_factory, agent_factory, category_factory):
        cat = category_factory()
        agent = agent_factory(category=cat, default_tags=["Blog"])
        job = self.run(job_factory(agent=agent), FakeWriter())

        assert job.status == S.SUCCEEDED
        article = job.article
        assert (article.status, article.origin, article.agent, article.author) == ("review", "ai", agent, agent.created_by)
        assert article.category == cat
        assert article.published_at is None
        assert [t.name for t in article.tags.all()] == ["Blog", "django", "ia"]
        assert article.sources == ["https://docs.djangoproject.com/"]
        assert article.reading_time >= 1
        assert (job.input_tokens, job.output_tokens, job.model_used) == (1000, 2000, "claude-opus-5-5")
        assert job.finished_at and job.error == ""

    def test_auto_publish_now(self, job_factory, agent_factory):
        job = self.run(job_factory(agent=agent_factory(publish_mode="publish")), FakeWriter())
        assert job.article.status == "published"
        assert job.article.published_at <= timezone.now()

    def test_auto_publish_scheduled(self, job_factory, agent_factory):
        when = timezone.now() + timedelta(days=1)
        job = self.run(job_factory(agent=agent_factory(publish_mode="publish"), publish_at=when), FakeWriter())
        assert job.article.published_at == when
        assert not Article.objects.filter(status="published", published_at__lte=timezone.now()).exists()

    def test_generated_fields_are_clamped(self, job_factory):
        writer = FakeWriter(title="T" * 300, excerpt="e " * 400, meta_description="m " * 200, tags=[f"t{i}" for i in range(20)])
        job = self.run(job_factory(), writer)
        article = job.article
        assert job.status == S.SUCCEEDED
        assert len(article.title) == 200 and len(article.excerpt) <= 300 and len(article.meta_description) <= 155
        assert article.tags.count() == 6

    def test_generated_article_is_seo_normalized_before_saving(self, job_factory):
        writer = FakeWriter(
            meta_description="a" * 200,
            tags=["#Django", "django", " IA "],
            content="# Artigo gerado\n\n## Abertura\n\nTexto.",
        )
        job = self.run(job_factory(), writer)
        assert job.status == S.SUCCEEDED
        assert job.article.meta_description == "a" * 155
        assert job.article.content == "## Abertura\n\nTexto."
        assert list(job.article.tags.values_list("name", flat=True)) == ["django", "ia"]

    def test_individual_job_logs_slop_without_blocking_publication(self, job_factory, agent_factory, caplog):
        writer = FakeWriter(content="## Abertura\n\nNo mundo atual, sinergia resolve.")
        with caplog.at_level(logging.INFO, logger="apps.agents.services"):
            job = self.run(job_factory(agent=agent_factory(publish_mode="publish")), writer)
        assert job.status == S.SUCCEEDED and job.article.status == "published"
        assert "no mundo atual" in caplog.text and "sinergia" in caplog.text
        assert "2 ocorrências" in caplog.text

    def test_job_receives_published_internal_link_candidates(self, job_factory, article_factory, fake_writer):
        article_factory("Artigo publicado")
        article_factory("Rascunho", published=False)
        job = self.run(job_factory(), None)
        assert job.status == S.SUCCEEDED
        assert fake_writer.briefs[0].internal_links == [
            {"title": "Artigo publicado", "url": "/artigos/artigo-publicado"}
        ]

    def test_duplicate_title_gets_unique_slug(self, job_factory, agent_factory):
        agent = agent_factory()
        first = self.run(job_factory(agent=agent), FakeWriter())
        second = self.run(job_factory(agent=agent), FakeWriter())
        assert first.article.slug != second.article.slug

    def test_transient_error_is_retried_with_backoff(self, job_factory):
        job = self.run(job_factory(), FakeWriter(error=TransientWriterError("rate limit")))
        assert job.status == S.PENDING
        assert job.error == "rate limit"
        assert job.scheduled_for > timezone.now() + timedelta(seconds=90)  # 2^1 minutos

    def test_transient_error_fails_after_max_attempts(self, job_factory, settings):
        job = job_factory(status=S.RUNNING, attempts=settings.AGENTS_JOB_MAX_ATTEMPTS)
        job = services.execute_job(job, FakeWriter(error=TransientWriterError("rate limit")))
        assert job.status == S.FAILED

    def test_permanent_error_fails_immediately(self, job_factory):
        job = self.run(job_factory(), FakeWriter(error=WriterError("recusou")))
        assert (job.status, job.error) == (S.FAILED, "recusou")
        assert not Article.objects.exists()

    def test_job_fails_without_any_staff_author(self, job_factory, agent_factory, staff):
        job = job_factory(agent=agent_factory())
        staff.is_staff = False
        staff.save()
        job = self.run(job, FakeWriter())
        assert job.status == S.FAILED and "staff" in job.error

    def test_fails_clearly_when_key_was_removed_after_scheduling(self, job_factory, staff):
        from apps.credentials.services import delete_credential_service

        job = job_factory()
        delete_credential_service(staff, "anthropic")
        writer = FakeWriter()
        job = self.run(job, writer)
        assert job.status == S.FAILED
        assert job.error == "no API key configured for provider 'anthropic'"
        assert writer.briefs == []

    def test_unexpected_error_does_not_crash(self, job_factory):
        job = self.run(job_factory(), FakeWriter(error=ZeroDivisionError("bug")))
        assert job.status == S.FAILED and "ZeroDivisionError" in job.error

    def test_uses_configured_writer_by_default(self, job_factory, fake_writer):
        job = self.run(job_factory(), None)
        assert job.status == S.SUCCEEDED
        assert len(fake_writer.briefs) == 1

    def test_real_writer_is_never_used_in_tests(self, job_factory):
        job = self.run(job_factory(), None)
        assert job.status == S.FAILED and "fake_writer" in job.error


def test_worker_tick_end_to_end(agent_factory, job_factory, fake_writer):
    agent_factory(cron_expression="0 9 * * *", next_run_at=timezone.now() - timedelta(minutes=1))
    job_factory()
    job_factory(scheduled_for=timezone.now() + timedelta(hours=1))
    assert services.run_worker_tick() == 2
    assert Article.objects.count() == 2
    assert GenerationJob.objects.filter(status=S.PENDING).count() == 1


def test_str(agent_factory, job_factory):
    agent = agent_factory("Redator")
    assert str(agent) == "Redator"
    assert str(job_factory(agent=agent)).startswith("Redator @ ")
