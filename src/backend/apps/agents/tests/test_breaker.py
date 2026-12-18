from datetime import timedelta

import pytest
from agno.exceptions import ModelProviderError
from django.utils import timezone

from apps.agents import services
from apps.agents.writer import NoCreditError, TransientWriterError, WriterError, classify_error
from apps.notifications.models import Notification
from apps.workflows.services import cancel_run_service, create_run_service, retry_run_service
from apps.agents.breaker import ERROR_MESSAGES
from apps.workflows.worker import enqueue_recurring_runs, run_workflow_tick

pytestmark = pytest.mark.django_db
CRON = "0 9 * * *"


def assert_paused(item, target, code, link):
    item.refresh_from_db()
    assert item.consecutive_failures == 3
    assert item.is_active and item.paused_at and not item.next_run_at
    assert ERROR_MESSAGES.get(code, "Falha na execução").lower() in item.paused_reason
    assert item.paused_link == link
    notice = Notification.objects.get(dedupe_key=f"breaker:{target}:{item.pk}")
    assert notice.kind == "breaker_tripped" and notice.level == "error"
    assert not notice.resolved_at and code in notice.body and notice.link == link
    item.next_run_at = timezone.now() - timedelta(minutes=1)
    item.save(update_fields=["next_run_at"])


def assert_resume(item, target, staff_api, reader_api):
    url = f"/{target}s/{item.pk}"
    item.refresh_from_db()
    assert item.paused_at and item.consecutive_failures == 0
    assert staff_api.get(url).json()["paused_link"] == item.paused_link != ""
    assert staff_api.get("/admin/summary").json()[f"paused_{target}s"] == 1
    assert reader_api.post(url + "/resume").status_code == 403
    body = staff_api.post(url + "/resume").json()
    assert body["consecutive_failures"] == 0 and body["paused_at"] is None and body["paused_reason"] == ""
    assert body["paused_link"] == ""
    item.refresh_from_db()
    assert item.paused_link == ""
    assert item.next_run_at > timezone.now()
    assert Notification.objects.get().resolved_at


def test_agent_breaker(staff, agent_factory, fake_writer, staff_api, reader_api):
    agent = agent_factory(cron_expression=CRON)
    fake_writer.error = WriterError("erro")
    for count in range(3):
        assert not Notification.objects.exists()
        services.create_job_service(staff, agent.pk)
        failed = services.execute_job(services.claim_next_job())
        assert failed.status == "failed"
        agent.refresh_from_db()
        assert agent.consecutive_failures == count + 1
    assert_paused(agent, "agent", "job_failed", f"/admin/execucoes?job={failed.pk}")
    assert services.enqueue_recurring_jobs() == 0
    fake_writer.error = None
    services.create_job_service(staff, agent.pk)
    job = services.execute_job(services.claim_next_job())
    assert job.article.versions.get().source == "ai_job"
    assert_resume(agent, "agent", staff_api, reader_api)


def test_workflow_breaker(staff, workflow_factory, fake_step_runner, staff_api, reader_api):
    workflow = workflow_factory(("draft",), topics=["Django"], cron_expression=CRON)
    fake_step_runner.errors["draft"] = WriterError("erro")
    for count in range(3):
        assert not Notification.objects.exists()
        failed = create_run_service(staff, workflow.pk)
        assert run_workflow_tick() == 1
        workflow.refresh_from_db()
        assert workflow.consecutive_failures == count + 1
    assert workflow.steps.get().agent.consecutive_failures == 0
    assert_paused(workflow, "workflow", "step_failed", f"/admin/fluxos/execucoes/{failed.pk}")
    assert enqueue_recurring_runs() == 0
    fake_step_runner.errors.clear()
    run = create_run_service(staff, workflow.pk)
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.article.versions.get().source == "workflow"
    assert_resume(workflow, "workflow", staff_api, reader_api)


def test_job_retry_cancel_and_exhaustion(staff, agent_factory, fake_writer, settings):
    settings.BREAKER_THRESHOLD = 2
    settings.AGENTS_JOB_MAX_ATTEMPTS = 2
    agent = agent_factory(consecutive_failures=1)
    job = services.create_job_service(staff, agent.pk)
    services.cancel_job_service(staff, job.pk)
    fake_writer.error = TransientWriterError("temporário")
    services.create_job_service(staff, agent.pk)
    assert services.execute_job(services.claim_next_job()).status == "pending"
    agent.refresh_from_db()
    assert agent.consecutive_failures == 1 and not agent.paused_at
    job = services.claim_next_job(timezone.now() + timedelta(hours=1))
    assert services.execute_job(job).status == "failed"
    agent.refresh_from_db()
    assert agent.consecutive_failures == 2 and agent.paused_at


def test_workflow_retry_cancel_and_success(staff, workflow_factory, fake_step_runner):
    workflow = workflow_factory(("draft",), consecutive_failures=1)
    cancel_run_service(staff, create_run_service(staff, workflow.pk).pk)
    fake_step_runner.errors["draft"] = TransientWriterError("temporário")
    create_run_service(staff, workflow.pk)
    run_workflow_tick()
    workflow.refresh_from_db()
    assert workflow.consecutive_failures == 1
    fake_step_runner.errors.clear()
    run_workflow_tick(now=timezone.now() + timedelta(hours=1))
    workflow.refresh_from_db()
    assert workflow.consecutive_failures == 0 and not Notification.objects.exists()


def test_resume_resets_failures_and_edit_cannot_unpause(staff_api, workflow_factory, agent_factory):
    paused = {"paused_at": timezone.now(), "paused_reason": "3 falhas", "paused_link": "/admin/x", "consecutive_failures": 3}
    agent = agent_factory(**paused)
    workflow = workflow_factory(topics=["Django"], **paused)
    for path in (f"/agents/{agent.pk}", f"/workflows/{workflow.pk}"):
        changed = staff_api.patch(path, {"cron_expression": CRON}).json()
        assert changed["paused_at"] and not changed["next_run_at"]
        resumed = staff_api.post(path + "/resume").json()
        assert resumed["consecutive_failures"] == 0 and resumed["next_run_at"]
        assert resumed["paused_link"] == ""


def test_stale_job_counts_only_on_final_attempt(agent_factory, job_factory, settings):
    agent = agent_factory()
    started = timezone.now() - timedelta(minutes=settings.AGENTS_JOB_STALE_MINUTES + 1)
    for attempts in (1, settings.AGENTS_JOB_MAX_ATTEMPTS):
        job_factory(agent, started_at=started, status="running", attempts=attempts)
    assert services.recover_stale_jobs() == 2
    agent.refresh_from_db()
    assert agent.consecutive_failures == 1


def test_stale_job_link_and_fallback_to_item_page(agent_factory, job_factory, settings):
    agent = agent_factory()
    started = timezone.now() - timedelta(minutes=settings.AGENTS_JOB_STALE_MINUTES + 1)
    jobs = [
        job_factory(agent, started_at=started, status="running", attempts=settings.AGENTS_JOB_MAX_ATTEMPTS)
        for _ in range(3)
    ]
    assert services.recover_stale_jobs() == 3
    agent.refresh_from_db()
    assert agent.paused_link.startswith("/admin/execucoes?job=")
    assert Notification.objects.get().link == agent.paused_link
    assert int(agent.paused_link.split("=")[1]) in {job.pk for job in jobs}


def test_record_failure_without_link_falls_back_to_item_page(agent_factory):
    from apps.agents import breaker
    from apps.agents.models import WritingAgent

    agent = agent_factory()
    for _ in range(3):
        breaker.record_failure(WritingAgent, agent.pk, "job_failed")
    agent.refresh_from_db()
    assert agent.paused_link == f"/admin/agentes/{agent.pk}"
    assert Notification.objects.get().link == agent.paused_link


@pytest.mark.parametrize(("status", "message"), [
    (400, "Your credit balance is too low to access the Anthropic API."),
    (400, "You have reached your specified API usage limits."),
    (402, "billing error"),
    (429, "You exceeded your current quota, please check your plan and billing details."),
])
def test_classify_no_credit(status, message):
    error = classify_error(ModelProviderError(message, status_code=status), "", "anthropic")
    assert isinstance(error, NoCreditError) and not error.retryable
    assert str(error).startswith("Sem crédito na API da Anthropic")


def test_agent_no_credit_notifies_on_first_failure(staff, agent_factory, fake_writer):
    agent = agent_factory()
    fake_writer.error = NoCreditError(agent.provider)
    services.create_job_service(staff, agent.pk)
    job = services.execute_job(services.claim_next_job())
    assert job.status == "failed"
    notice = Notification.objects.get()
    assert notice.dedupe_key == f"credit:{agent.provider}" and notice.level == "error"
    assert notice.link == f"/admin/execucoes?job={job.pk}" and not notice.resolved_at
    fake_writer.error = None
    services.create_job_service(staff, agent.pk)
    services.execute_job(services.claim_next_job())
    notice.refresh_from_db()
    assert notice.resolved_at


def test_workflow_no_credit_notifies_on_first_failure(staff, workflow_factory, fake_step_runner):
    workflow = workflow_factory(("draft",), topics=["Django"])
    provider = workflow.steps.get().agent.provider
    fake_step_runner.errors["draft"] = NoCreditError(provider)
    for _ in range(2):  # dois fluxos parados pelo mesmo saldo geram um aviso só
        run = create_run_service(staff, workflow.pk)
        run_workflow_tick()
    run.refresh_from_db()
    assert (run.status, run.error_code) == ("failed", "no_credit")
    notice = Notification.objects.get()
    assert notice.link == f"/admin/fluxos/execucoes/{run.pk}" and not notice.resolved_at
    fake_step_runner.errors.clear()
    retry_run_service(staff, run.pk)
    run_workflow_tick()
    notice.refresh_from_db()
    assert notice.resolved_at
