from datetime import timedelta

import pytest
from django.utils import timezone

from apps.agents.services import run_daily_maintenance
from apps.notifications.models import Notification
from apps.notifications.services import notify, resolve

pytestmark = pytest.mark.django_db


def test_dedupe_only_active():
    args = ("approval_waiting", "Aprovação", "Pendente", "/admin/revisao")
    first = notify(*args, dedupe_key="approval:1")
    second = notify(*args, dedupe_key="approval:2")
    updated = notify("approval_waiting", "Novo", "Texto", "/admin", "info", "approval:1")
    assert updated.pk == first.pk and updated.created_at >= first.created_at
    assert (updated.title, updated.body, updated.link, updated.level) == ("Novo", "Texto", "/admin", "info")
    resolve("approval:1")
    first.refresh_from_db()
    assert first.resolved_at and second.resolved_at is None
    assert notify(*args, dedupe_key="approval:1").pk != first.pk
    assert notify(*args).pk != notify(*args).pk


def test_failure_is_logged_and_does_not_break_transaction(caplog):
    assert notify("approval_waiting", "x" * 256, "", "") is None
    assert "Não foi possível registrar" in caplog.text
    assert not Notification.objects.exists()


def test_daily_cleanup():
    now = timezone.now()
    args = ("refresh_pending", "Atualização", "Pendente", "/admin")
    old, recent, active = [notify(*args) for _ in range(3)]
    Notification.objects.filter(pk=old.pk).update(resolved_at=now - timedelta(days=31))
    Notification.objects.filter(pk=recent.pk).update(resolved_at=now - timedelta(days=30))
    run_daily_maintenance(now)
    run_daily_maintenance(now + timedelta(hours=1))
    assert set(Notification.objects.values_list("pk", flat=True)) == {recent.pk, active.pk}
    run_daily_maintenance(now + timedelta(days=1))
    assert Notification.objects.get() == active
