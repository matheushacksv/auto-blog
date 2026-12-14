from datetime import datetime
from typing import Any

from ninja import Schema
from pydantic import Field


class ConfigOut(Schema):
    configured: bool
    property: str
    client_email: str
    last_sync_at: datetime | None
    last_error: str
    last_error_code: str


class ConfigIn(Schema):
    property: str = Field(max_length=300)
    # texto do arquivo JSON ou o próprio objeto; omitido = mantém o já salvo
    service_account_json: str | dict[str, Any] | None = None


class TotalsOut(Schema):
    clicks: int
    impressions: int
    ctr: float
    position: float | None
    clicks_prev: int
    impressions_prev: int
    position_prev: float | None


class PageOut(Schema):
    path: str
    title: str | None
    clicks: int
    impressions: int
    position: float | None


class QueryOut(Schema):
    query: str
    clicks: int
    impressions: int
    position: float | None


class OpportunityOut(Schema):
    query: str
    impressions: int
    clicks: int
    position: float
    path: str | None


class RefreshMetricsOut(Schema):
    clicks_now: int
    clicks_prev: int
    position_now: float | None
    position_prev: float | None


class RefreshCandidateOut(Schema):
    article_id: int
    slug: str
    title: str
    reason: str
    metrics: RefreshMetricsOut | None


class OverviewOut(Schema):
    configured: bool
    last_sync_at: datetime | None
    totals: TotalsOut
    top_pages: list[PageOut]
    top_queries: list[QueryOut]
    opportunities: list[OpportunityOut]
    refresh_candidates: list[RefreshCandidateOut]
