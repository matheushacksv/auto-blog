from datetime import date, timedelta

import pytest
from django.utils import timezone

from apps.search_console.client import SearchConsoleError, SearchConsoleForbidden
from apps.search_console.models import PagePerformance, QueryPerformance

SECRET = "SECRETKEY123"
BLOG = "https://blog.test"


def service_account(**extra) -> dict:
    return {
        "type": "service_account", "client_email": "leitor@projeto.iam.gserviceaccount.com",
        "private_key": f"-----BEGIN PRIVATE KEY-----\n{SECRET}\n-----END PRIVATE KEY-----\n", **extra,
    }


class FakeSearchConsole:
    """Client falso: devolve as linhas registradas por (dia, dimensões) e guarda cada chamada."""

    def __init__(self):
        self.pages = {}  # date -> [(url, clicks, impressions, position)]
        self.queries = {}  # date -> [(query, url, clicks, impressions, position)]
        self.error: Exception | None = None
        self.calls = []

    def query(self, info, site, *, start, end, dimensions, row_limit=5000):
        self.calls.append({"site": site, "start": start, "end": end, "dimensions": dimensions, "limit": row_limit})
        if self.error:
            raise self.error
        day = start.isoformat()
        if dimensions == ["date", "page"]:
            return [
                {"keys": [day, url], "clicks": c, "impressions": i, "ctr": 0, "position": p}
                for url, c, i, p in self.pages.get(start, [])
            ]
        return [
            {"keys": [day, q, url], "clicks": c, "impressions": i, "ctr": 0, "position": p}
            for q, url, c, i, p in self.queries.get(start, [])
        ]

    def forbid(self):
        self.error = SearchConsoleForbidden()

    def fail(self, code="search_console_unavailable"):
        self.error = SearchConsoleError("o Search Console respondeu HTTP 500", code)


@pytest.fixture(autouse=True)
def blog_url(settings):
    settings.BLOG_URL = BLOG


@pytest.fixture(autouse=True)
def gsc(monkeypatch) -> FakeSearchConsole:
    """Nenhum teste fala com o Google: o client é sempre este fake."""
    fake = FakeSearchConsole()
    monkeypatch.setattr("apps.search_console.services.get_search_console_client", lambda: fake)
    return fake


@pytest.fixture
def configured(db, staff):
    from apps.search_console.services import save_config_service

    return save_config_service(staff, "sc-domain:blog.test", service_account())


def today() -> date:
    return timezone.localdate()


def add_page(path, *, days_ago, clicks, impressions, position=5.0):
    return PagePerformance.objects.create(
        date=today() - timedelta(days=days_ago), path=path, clicks=clicks, impressions=impressions,
        ctr=clicks / impressions if impressions else 0, position=position,
    )


def add_query(query, path, *, days_ago, clicks=0, impressions=10, position=10.0):
    return QueryPerformance.objects.create(
        date=today() - timedelta(days=days_ago), query=query, path=path, clicks=clicks,
        impressions=impressions, position=position,
    )
