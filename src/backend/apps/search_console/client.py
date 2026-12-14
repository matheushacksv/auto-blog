"""Acesso à API do Search Console. Os testes substituem o client por um fake (settings.SEARCH_CONSOLE_CLIENT)."""

from datetime import date
from typing import Protocol
from urllib.parse import quote

from django.conf import settings
from django.utils.module_loading import import_string

SCOPE = "https://www.googleapis.com/auth/webmasters.readonly"
ENDPOINT = "https://searchconsole.googleapis.com/webmasters/v3/sites/{site}/searchAnalytics/query"
TIMEOUT_SECONDS = 60


class SearchConsoleError(Exception):
    def __init__(self, message: str, code: str = "search_console_error"):
        super().__init__(message)
        self.code = code


class SearchConsoleForbidden(SearchConsoleError):
    def __init__(self, message: str = "sem acesso à propriedade"):
        super().__init__(message, "search_console_forbidden")


class SearchConsoleClient(Protocol):
    def query(
        self, service_account: dict, site: str, *, start: date, end: date, dimensions: list[str], row_limit: int = 5000
    ) -> list[dict]:
        """Linhas `{"keys": [...], "clicks", "impressions", "ctr", "position"}`."""
        ...


class GoogleSearchConsoleClient:
    def query(self, service_account, site, *, start, end, dimensions, row_limit=5000):
        from google.auth.transport.requests import AuthorizedSession
        from google.oauth2 import service_account as google_service_account

        try:
            credentials = google_service_account.Credentials.from_service_account_info(
                service_account, scopes=[SCOPE]
            )
            session = AuthorizedSession(credentials)
            response = session.post(
                ENDPOINT.format(site=quote(site, safe="")),
                json={
                    "startDate": start.isoformat(), "endDate": end.isoformat(), "dimensions": dimensions,
                    "rowLimit": row_limit, "type": "web",
                },
                timeout=TIMEOUT_SECONDS,
            )
        except SearchConsoleError:
            raise
        except Exception as exc:  # credencial malformada, rede, refresh do token
            raise SearchConsoleError(f"falha ao acessar o Google ({type(exc).__name__})", "search_console_unavailable") from exc
        if response.status_code in {401, 403, 404}:
            raise SearchConsoleForbidden()
        if response.status_code != 200:
            raise SearchConsoleError(
                f"o Search Console respondeu HTTP {response.status_code}", "search_console_unavailable"
            )
        return response.json().get("rows", [])


def get_search_console_client() -> SearchConsoleClient:
    return import_string(settings.SEARCH_CONSOLE_CLIENT)()
