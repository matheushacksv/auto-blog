from datetime import timedelta
from io import StringIO
from uuid import uuid4

import pytest
from django.core.management import call_command
from django.utils import timezone
from ninja_jwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from apps.agents.services import run_embedding_maintenance, run_worker_tick

pytestmark = pytest.mark.django_db


def make_token(user, expires_at):
    return OutstandingToken.objects.create(
        user=user, jti=uuid4().hex, token="token", expires_at=expires_at,
    )


def test_daily_maintenance_flushes_expired_tokens_once_per_day(staff):
    now = timezone.now()
    expired = make_token(staff, now - timedelta(minutes=1))
    blacklisted = BlacklistedToken.objects.create(token=expired)
    alive = make_token(staff, now + timedelta(days=2))

    assert run_worker_tick(now=now) == 0
    assert not OutstandingToken.objects.filter(pk=expired.pk).exists()
    assert not BlacklistedToken.objects.filter(pk=blacklisted.pk).exists()
    assert OutstandingToken.objects.filter(pk=alive.pk).exists()

    another = make_token(staff, now - timedelta(hours=1))
    assert run_worker_tick(now=now + timedelta(hours=1)) == 0
    assert OutstandingToken.objects.filter(pk=another.pk).exists()

    assert run_worker_tick(now=now + timedelta(days=1)) == 0
    assert not OutstandingToken.objects.filter(pk=another.pk).exists()
    assert OutstandingToken.objects.filter(pk=alive.pk).exists()


def test_run_agents_command_runs_daily_maintenance(staff):
    now = timezone.now()
    expired = make_token(staff, now - timedelta(minutes=1))
    call_command("run_agents", once=True, stdout=StringIO())
    assert not OutstandingToken.objects.filter(pk=expired.pk).exists()

    another = make_token(staff, now - timedelta(minutes=1))
    call_command("run_agents", once=True, stdout=StringIO())
    assert OutstandingToken.objects.filter(pk=another.pk).exists()


def test_embedding_maintenance_runs_at_most_once_per_minute(monkeypatch):
    calls = []
    monkeypatch.setattr("apps.agents.services.embeddings_enabled", lambda: True)
    monkeypatch.setattr(
        "apps.agents.services.index_embeddings",
        lambda batch: calls.append(batch) or 0,
    )
    now = timezone.now()

    assert run_embedding_maintenance(now) == 0
    assert run_embedding_maintenance(now + timedelta(seconds=59)) == 0
    assert run_embedding_maintenance(now + timedelta(minutes=1)) == 0
    assert calls == [20, 20]
