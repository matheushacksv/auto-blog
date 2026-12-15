from datetime import date, datetime
from typing import Literal

from ninja import Schema


class ArticleCountsOut(Schema):
    draft: int
    review: int
    published: int
    archived: int
    scheduled: int  # publicados com published_at no futuro (também contam em `published`)


class TestimonialCountsOut(Schema):
    draft: int
    published: int


class AgentCountsOut(Schema):
    total: int
    active: int
    scheduled: int  # ativos com cron


class JobCountsOut(Schema):
    pending: int
    running: int
    failed_last_7d: int
    succeeded_last_7d: int


class NextRunOut(Schema):
    agent_id: int
    agent_name: str
    next_run_at: datetime


class RecentJobArticleOut(Schema):
    slug: str
    title: str


class RecentJobOut(Schema):
    id: int
    agent_id: int
    agent_name: str
    status: str
    topic: str
    article: RecentJobArticleOut | None
    error: str
    created_at: datetime
    finished_at: datetime | None

    @staticmethod
    def resolve_agent_name(obj) -> str:
        return obj.agent.name


class CredentialStatusOut(Schema):
    provider: str
    configured: bool


class AdminSummaryOut(Schema):
    paused_agents: int
    paused_workflows: int
    articles: ArticleCountsOut
    testimonials: TestimonialCountsOut
    agents: AgentCountsOut
    jobs: JobCountsOut
    next_runs: list[NextRunOut]
    recent_jobs: list[RecentJobOut]
    credentials: list[CredentialStatusOut]


class CalendarEventOut(Schema):
    id: str
    kind: Literal["published", "scheduled", "agent_run", "workflow_run", "waiting_approval"]
    at: datetime
    title: str
    subtitle: str | None
    status: str | None
    link: str
    projected: bool


class CalendarOut(Schema):
    events: list[CalendarEventOut]


class CalendarFilters(Schema):
    start: date
    end: date
