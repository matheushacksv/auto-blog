from datetime import timedelta
from io import StringIO

import pytest
from django.core.management import call_command
from django.utils import timezone

from apps.agents.models import GenerationJob

pytestmark = pytest.mark.django_db


def test_run_agents_once_processes_due_jobs(job_factory, fake_writer):
    job = job_factory()
    out = StringIO()
    call_command("run_agents", "--once", stdout=out)
    job.refresh_from_db()
    assert job.status == GenerationJob.Status.SUCCEEDED
    assert "processed 1 job(s)" in out.getvalue()
    assert "worker stopped" in out.getvalue()


def test_run_agents_once_with_nothing_to_do(fake_writer):
    out = StringIO()
    call_command("run_agents", "--once", stdout=out)
    assert "processed" not in out.getvalue()


def test_future_jobs_are_left_alone(job_factory, fake_writer):
    job = job_factory(scheduled_for=timezone.now() + timedelta(hours=1))
    call_command("run_agents", "--once", stdout=StringIO())
    job.refresh_from_db()
    assert job.status == GenerationJob.Status.PENDING


def test_loop_stops_on_signal(monkeypatch):
    """Sem --once o worker roda em loop até receber SIGTERM/SIGINT."""
    from apps.agents.management.commands import run_agents

    calls = []
    command = run_agents.Command(stdout=StringIO())

    def tick():
        calls.append(1)
        if len(calls) == 2:
            command._request_stop()
        return 0

    monkeypatch.setattr(run_agents, "run_worker_tick", tick)
    monkeypatch.setattr(run_agents.time, "sleep", lambda _: None)
    command.handle(once=False, interval=3)
    assert len(calls) == 2
