from datetime import timedelta

import pytest
from django.utils import timezone

from apps.agents.models import MaintenanceRun
from apps.search_console.models import PagePerformance, QueryPerformance, SearchConsoleConfig
from apps.search_console.services import (
    MAINTENANCE_NAME,
    page_path,
    run_scheduled_sync,
    sync_search_console,
)
from apps.search_console.tests.conftest import BLOG, today

pytestmark = pytest.mark.django_db


def seed(gsc, days=5):
    for n in range(1, days + 1):
        day = today() - timedelta(days=n)
        gsc.pages[day] = [(f"{BLOG}/artigos/a", 10, 100, 4.0)]
        gsc.queries[day] = [("django", f"{BLOG}/artigos/a", 10, 100, 4.0)]


def test_page_path_is_restricted_to_the_blog_domain():
    assert page_path(f"{BLOG}/artigos/a") == "/artigos/a"
    assert page_path(f"{BLOG}/artigos/a/?utm=1#x") == "/artigos/a"
    assert page_path("https://www.blog.test/") == "/"
    assert page_path("https://outro.test/artigos/a") is None
    assert page_path(f"{BLOG}/" + "x" * 400) is None


def test_first_sync_backfills_90_days(configured, gsc):
    seed(gsc, days=90)
    config = sync_search_console()
    assert config.last_error == "" and config.last_sync_at is not None
    days = sorted({call["start"] for call in gsc.calls})
    assert len(days) == 90 and days[0] == today() - timedelta(days=90) and days[-1] == today() - timedelta(days=1)
    assert all(call["start"] == call["end"] and call["limit"] == 5000 for call in gsc.calls)
    assert {tuple(call["dimensions"]) for call in gsc.calls} == {("date", "page"), ("date", "query", "page")}
    assert all(call["site"] == "sc-domain:blog.test" for call in gsc.calls)
    assert PagePerformance.objects.count() == 90 and QueryPerformance.objects.count() == 90


def test_incremental_sync_refetches_the_last_three_days(configured, gsc):
    seed(gsc)
    sync_search_console()
    gsc.calls.clear()
    sync_search_console()
    days = sorted({call["start"] for call in gsc.calls})
    last = today() - timedelta(days=1)
    assert days == [last - timedelta(days=3 - n) for n in range(4)]
    assert PagePerformance.objects.count() == 5  # sem duplicar


def test_resync_updates_revised_numbers_and_merges_urls_of_the_same_page(configured, gsc):
    day = today() - timedelta(days=1)
    gsc.pages[day] = [(f"{BLOG}/artigos/a", 4, 40, 2.0), (f"{BLOG}/artigos/a/?utm=x", 6, 60, 7.0), ("https://x.test/artigos/a", 9, 9, 1.0)]
    gsc.queries[day] = [("django", f"{BLOG}/artigos/a", 1, 10, 3.0), ("django", f"{BLOG}/artigos/a?x=1", 1, 30, 5.0)]
    sync_search_console()
    page = PagePerformance.objects.get(date=day)
    assert (page.path, page.clicks, page.impressions) == ("/artigos/a", 10, 100)
    assert page.ctr == pytest.approx(0.1) and page.position == pytest.approx(5.0)
    query = QueryPerformance.objects.get(date=day)
    assert (query.clicks, query.impressions) == (2, 40) and query.position == pytest.approx(4.5)

    gsc.pages[day] = [(f"{BLOG}/artigos/a", 20, 100, 3.0)]
    sync_search_console()
    assert PagePerformance.objects.filter(date=day).count() == 1
    assert PagePerformance.objects.get(date=day).clicks == 20


def test_retention_drops_data_older_than_16_months(configured, gsc):
    old = today() - timedelta(days=500)
    PagePerformance.objects.create(date=old, path="/artigos/a", clicks=1, impressions=1)
    QueryPerformance.objects.create(date=old, query="q", path="/artigos/a")
    recent = today() - timedelta(days=400)
    PagePerformance.objects.create(date=recent, path="/artigos/a", clicks=1, impressions=1)
    sync_search_console()
    assert list(PagePerformance.objects.values_list("date", flat=True)) == [recent]
    assert not QueryPerformance.objects.exists()


def test_permission_error_is_saved_and_does_not_raise(configured, gsc):
    gsc.forbid()
    config = sync_search_console()
    assert config.last_error_code == "search_console_forbidden"
    assert "leitor@projeto.iam.gserviceaccount.com" in config.last_error
    assert config.last_sync_at is None
    gsc.error = None
    assert sync_search_console().last_error == ""


def test_other_errors_and_unexpected_failures_are_recorded(configured, gsc):
    gsc.fail()
    assert sync_search_console().last_error_code == "search_console_unavailable"
    gsc.error = RuntimeError("boom")
    config = sync_search_console()
    assert config.last_error_code == "sync_failed" and "boom" not in config.last_error


def test_unreadable_stored_credential(configured):
    SearchConsoleConfig.objects.update(encrypted_service_account="lixo")
    assert sync_search_console().last_error_code == "credential_unreadable"


def test_scheduled_sync_runs_once_a_day_and_only_when_configured(gsc):
    assert run_scheduled_sync() is False and not gsc.calls
    SearchConsoleConfig.objects.create(pk=1, property="sc-domain:blog.test")
    assert run_scheduled_sync() is False  # sem service account
    from apps.search_console.services import save_config_service
    from apps.users.models import User

    staff = User.objects.create_user(email="s@blog.com", password="x", is_staff=True)
    save_config_service(staff, "sc-domain:blog.test", {"type": "service_account", "client_email": "a@b.c", "private_key": "k"})
    now = timezone.now()
    assert run_scheduled_sync(now) is True and gsc.calls
    gsc.calls.clear()
    assert run_scheduled_sync(now + timedelta(hours=23)) is False and not gsc.calls
    assert run_scheduled_sync(now + timedelta(hours=25)) is True and gsc.calls


def test_scheduled_sync_retries_in_an_hour_after_an_error(configured, gsc):
    gsc.forbid()
    now = timezone.now()
    assert run_scheduled_sync(now) is True
    assert run_scheduled_sync(now + timedelta(minutes=30)) is False
    assert run_scheduled_sync(now + timedelta(minutes=61)) is True
    assert MaintenanceRun.objects.filter(name=MAINTENANCE_NAME).count() == 1


def test_run_agents_syncs_without_breaking_the_worker(configured, gsc, fake_writer):
    from io import StringIO

    from django.core.management import call_command

    gsc.error = RuntimeError("boom")
    out = StringIO()
    call_command("run_agents", "--once", stdout=out)
    assert "worker stopped" in out.getvalue()
    assert SearchConsoleConfig.objects.get().last_error_code == "sync_failed"
