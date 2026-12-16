from datetime import datetime
from typing import Annotated, Any, Literal, Self

from ninja import ModelSchema, Schema
from pydantic import Field, model_validator

from apps.agents.schemas import CreatorOut, JobStatus, _aware, _clean_topics
from apps.agents.sources import context_article, find_blocked_mentions, source_policy
from apps.articles.schemas import CategoryOut, _clean_tags
from apps.personas.models import Persona
from apps.personas.schemas import CategoryRefOut, PersonaRefOut, RunPersonaOut
from apps.workflows.models import StepKind, Workflow, WorkflowRun, WorkflowStepRun
from apps.workflows.services import recorded_cost, run_cost
from core.text import make_excerpt


PersonaMode = Literal["none", "fixed", "random"]


class StepIn(Schema):
    key: str = ""
    name: str = Field(min_length=1, max_length=100)
    kind: StepKind
    agent_id: int | None = None
    instructions: str = ""
    config: Any = Field(default_factory=dict)
    transitions: Any = Field(default_factory=list)


class AgentRefOut(Schema):
    id: int
    name: str
    provider: str
    model: str


class StepOut(StepIn):
    id: int
    position: int
    agent: AgentRefOut | None
    config: dict
    transitions: list[dict]


class WorkflowPatch(Schema):
    name: str | None = Field(default=None, max_length=100)
    description: str | None = Field(default=None, max_length=300)
    mode: Literal["new", "refresh"] | None = None
    is_active: bool | None = None
    topics: list[str] | None = None
    category_id: int | None = None
    persona_mode: PersonaMode | None = None
    persona_id: int | None = None
    persona_category_id: int | None = None
    default_tags: list[str] | None = None
    cron_expression: str | None = Field(default=None, max_length=100)
    steps: list[StepIn] | None = None

    @model_validator(mode="after")
    def normalize(self) -> Self:
        for field in self.model_fields_set - {"category_id", "persona_id", "persona_category_id"}:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        if self.name is not None:
            self.name = " ".join(self.name.split())
            if not self.name:
                raise ValueError("name cannot be blank")
        if self.topics is not None:
            self.topics = _clean_topics(self.topics)
        if self.default_tags is not None:
            self.default_tags = _clean_tags(self.default_tags)
        return self


class WorkflowIn(WorkflowPatch):
    persona_mode: PersonaMode = "none"
    name: str = Field(max_length=100)
    description: str = ""
    mode: Literal["new", "refresh"] = "new"
    is_active: bool = True
    topics: list[str] = Field(default_factory=list)
    default_tags: list[str] = Field(default_factory=list)
    cron_expression: str = ""
    steps: list[StepIn] = Field(default_factory=list)


class ProblemOut(Schema):
    code: str
    step_key: str | None
    message: str


class SimulationScenario(Schema):
    review_scores: list[Annotated[int, Field(ge=0, le=100)]] = Field(default_factory=lambda: [85], max_length=50)
    approvals: list[Literal["approve", "changes", "reject", "timeout"]] = Field(
        default_factory=lambda: ["approve"], max_length=50,
    )
    has_cover: bool = True
    penalties: int = Field(default=0, ge=0, le=100)

    @model_validator(mode="after")
    def defaults(self) -> Self:
        self.review_scores = self.review_scores or [85]
        self.approvals = self.approvals or ["approve"]
        return self


class EstimateIn(Schema):
    steps: list[StepIn]
    mode: Literal["new", "refresh"] = "new"


class RepeatOut(Schema):
    min: int
    max: int


class StepEstimateOut(Schema):
    key: str
    kind: StepKind
    model: str | None
    effort: str | None
    input_tokens: int
    output_tokens: int
    usd: str | None
    basis: Literal["history", "default"]
    samples: int
    repeats: RepeatOut


class EstimateOut(Schema):
    steps: list[StepEstimateOut]
    total_min_usd: str
    total_max_usd: str
    notes: list[str]


class SimulateIn(EstimateIn):
    scenario: SimulationScenario = Field(default_factory=SimulationScenario)


class SimulateSavedIn(Schema):
    scenario: SimulationScenario = Field(default_factory=SimulationScenario)


class SimulationStepOut(Schema):
    index: int
    step_key: str
    step_name: str
    kind: StepKind
    visit: int
    vars: dict
    decision: str | None
    next: str
    reason: str


class SimulationOut(Schema):
    valid: bool
    problems: list[ProblemOut]
    path: list[SimulationStepOut]
    outcome: Literal["published", "scheduled", "review", "draft", "nothing_to_refresh", "loop_limit"]
    summary: str
    warnings: list[str]


class WorkflowRefOut(Schema):
    id: int
    name: str


class ArticleRefOut(Schema):
    id: int
    slug: str
    title: str
    status: str


class WorkflowRunListOut(ModelSchema):
    workflow: WorkflowRefOut
    article: ArticleRefOut | None
    target_article: ArticleRefOut | None
    refresh_reason: str | None
    pending_refresh: bool

    @staticmethod
    def resolve_refresh_reason(obj):
        return (obj.context.get("refresh") or {}).get("reason")

    @staticmethod
    def resolve_pending_refresh(obj):
        return bool(obj.context.get("pending_refresh"))

    class Meta:
        model = WorkflowRun
        fields = [
            "id", "trigger", "topic", "status", "outcome", "current_step", "scheduled_for",
            "started_at", "finished_at", "created_at", "error", "error_code", "input_tokens", "output_tokens",
        ]


class StepRunOut(ModelSchema):
    cost_usd: str | None

    @staticmethod
    def resolve_cost_usd(obj):
        return recorded_cost(obj)

    class Meta:
        model = WorkflowStepRun
        fields = [
            "id", "step_key", "step_name", "kind", "iteration", "status", "summary", "output",
            "error", "input_tokens", "output_tokens", "model_used", "started_at", "finished_at",
        ]


class CoverIn(Schema):
    prompt: str = Field(default="", max_length=1000)


class CoverJobOut(Schema):
    status: Literal["pending", "running", "done", "failed"]
    prompt: str
    error: str
    requested_at: str | None
    finished_at: str | None


class CompetitorMentionOut(Schema):
    name: str
    count: int


class WorkflowRunOut(WorkflowRunListOut):
    competitor_mentions: list[CompetitorMentionOut]

    @staticmethod
    def resolve_competitor_mentions(obj):
        return find_blocked_mentions(context_article(obj.context), source_policy())

    cost_usd: str | None
    cost_partial: bool

    @staticmethod
    def resolve_cost_usd(obj):
        return run_cost(obj.steps.all()) or "0.00"

    @staticmethod
    def resolve_cost_partial(obj):
        return any(
            (step.input_tokens or step.output_tokens) and recorded_cost(step) is None for step in obj.steps.all()
        )

    persona: RunPersonaOut | None

    @staticmethod
    def resolve_persona(obj):
        persona_id = obj.context.get("persona_id")
        return Persona.objects.filter(pk=persona_id).first() if persona_id else None

    cover_image_url: str | None
    cover_job: CoverJobOut | None
    steps: list[StepRunOut]
    workflow_steps: list[StepOut]
    final_score: int | None
    refresh: dict | None
    previous_article: dict | None

    @staticmethod
    def resolve_cover_image_url(obj):
        return obj.context.get("cover_image_url")

    @staticmethod
    def resolve_cover_job(obj):
        return obj.context.get("cover_job")

    @staticmethod
    def resolve_refresh(obj):
        return obj.context.get("refresh")

    @staticmethod
    def resolve_previous_article(obj):
        return obj.context.get("previous_article")

    @staticmethod
    def resolve_final_score(obj):
        return obj.context.get("last_review", {}).get("score")


class WorkflowBaseOut(ModelSchema):
    persona_mode: PersonaMode
    persona_id: int | None
    persona_category_id: int | None
    persona: PersonaRefOut | None
    persona_category: CategoryRefOut | None
    category: CategoryOut | None
    created_by: CreatorOut | None
    problems: list[ProblemOut]
    last_run: WorkflowRunListOut | None

    class Meta:
        model = Workflow
        fields = [
            "id", "name", "description", "mode", "is_active", "topics", "default_tags", "cron_expression",
            "next_run_at", "created_at", "updated_at",
            "consecutive_failures", "paused_at", "paused_reason", "paused_link",
        ]

    @staticmethod
    def resolve_last_run(obj):
        return next(iter(obj.latest_runs), None)

    @staticmethod
    def resolve_problems(obj):
        from apps.workflows.services import workflow_problems

        return workflow_problems(obj)


class WorkflowOut(WorkflowBaseOut):
    steps: list[StepOut]


class WorkflowListOut(WorkflowBaseOut):
    step_count: int
    kinds: list[StepKind]

    @staticmethod
    def resolve_step_count(obj):
        return len(obj.steps.all())

    @staticmethod
    def resolve_kinds(obj):
        return [step.kind for step in obj.steps.all()]


class ConfigFieldOut(Schema):
    name: str
    type: Literal["int", "str", "enum"]
    label: str
    default: int | str | None
    min: int | None = None
    max: int | None = None
    options: list[str] | None = None


class StepKindOut(Schema):
    kind: StepKind
    label: str
    description: str
    needs_agent: bool
    needs_article: bool
    terminal: bool
    config_fields: list[ConfigFieldOut]
    vars: list[str]


class WorkflowTemplateOut(Schema):
    key: str = ""
    name: str
    description: str
    workflow: WorkflowIn


class WorkflowRunIn(Schema):
    topic: str = Field(default="", max_length=300)
    scheduled_for: datetime | None = None
    article_id: int | None = None

    @model_validator(mode="after")
    def normalize(self) -> Self:
        self.topic = " ".join(self.topic.split())
        if self.scheduled_for is not None:
            self.scheduled_for = _aware(self.scheduled_for)
        return self


class WorkflowRunFilters(Schema):
    workflow_id: int | None = None
    status: JobStatus | None = None


class ApprovalArticleIn(Schema):
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1)
    excerpt: str | None = Field(default=None, max_length=300)
    meta_description: str | None = Field(default=None, max_length=160)
    tags: list[str] = []

    @model_validator(mode="after")
    def normalize(self) -> Self:
        self.title = " ".join(self.title.split())
        self.content = self.content.strip()
        if not self.title or not self.content:
            raise ValueError("title and content cannot be blank")
        self.tags = _clean_tags(self.tags)
        if not self.excerpt:
            self.excerpt = make_excerpt(self.content)
        if not self.meta_description:
            self.meta_description = make_excerpt(self.excerpt, max_length=160)
        return self


class ApprovalIn(Schema):
    action: Literal["approve", "changes", "reject"]
    comment: str = ""
    article: ApprovalArticleIn | None = None
    persona_id: int | None = None


class ReviewLastOut(Schema):
    score: int | None = None
    issues: list[str] = []
    llm_score: int | None = None
    penalties: dict[str, int] = {}
    unsupported_claims: list[str] = []


class WaitingArticleOut(Schema):
    title: str
    excerpt: str
    word_count: int


class WaitingStepOut(Schema):
    key: str
    name: str


class WaitingRunOut(Schema):
    run_id: int
    workflow: WorkflowRefOut
    step: WaitingStepOut
    article: WaitingArticleOut
    last_review: ReviewLastOut
    waiting_since: datetime
    waiting_until: datetime | None


class ReviewAgentOut(Schema):
    id: int
    name: str


class ReviewArticleOut(Schema):
    id: int
    slug: str
    title: str
    excerpt: str
    origin: str
    agent: ReviewAgentOut | None
    workflow_run_id: int | None
    last_review: ReviewLastOut | None
    updated_at: datetime


class ReviewCountsOut(Schema):
    waiting_runs: int
    review_articles: int
    pending_refreshes: int = 0
    total: int


class PendingRefreshOut(Schema):
    run_id: int
    workflow: WorkflowRefOut
    target_article: ArticleRefOut
    reason: str | None
    metrics: dict | None
    article: WaitingArticleOut
    last_review: ReviewLastOut
    finished_at: datetime | None


class ReviewQueueOut(Schema):
    waiting_runs: list[WaitingRunOut]
    review_articles: list[ReviewArticleOut]
    pending_refreshes: list[PendingRefreshOut] = []
    counts: ReviewCountsOut
