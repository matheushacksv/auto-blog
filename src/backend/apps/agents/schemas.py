from datetime import datetime, timedelta
from typing import Literal, Self
from urllib.parse import urlsplit

from django.core.exceptions import ValidationError
from django.core.validators import DomainNameValidator
from django.utils import timezone
from ninja import ModelSchema, Schema
from pydantic import Field, model_validator
from pydantic_core import PydanticCustomError

from apps.agents.catalog import default_model, is_valid_model
from apps.agents.models import GenerationJob, SourceRule, WritingAgent
from apps.agents.scheduling import MIN_INTERVAL, is_valid_cron, shortest_interval
from apps.articles.models import Article
from apps.articles.schemas import CategoryOut, _clean_tags
from core.exceptions import ServiceError

MAX_TOPICS = 30

ProviderName = Literal["anthropic", "openai"]
AgentEffort = Literal["low", "medium", "high", "xhigh"]
PublishMode = Literal["review", "publish"]
JobStatus = Literal["pending", "running", "waiting", "succeeded", "failed", "cancelled"]


def _clean_topics(topics: list[str] | None) -> list[str] | None:
    if topics is None:
        return None
    seen: dict[str, str] = {}
    for topic in topics:
        cleaned = " ".join(topic.split())
        if cleaned and cleaned.lower() not in seen:
            seen[cleaned.lower()] = cleaned
    if len(seen) > MAX_TOPICS:
        raise ValueError(f"at most {MAX_TOPICS} topics are allowed")
    return list(seen.values())


def _clean_cron(expression: str | None) -> str | None:
    if expression is None:
        return None
    expression = " ".join(expression.split())
    if not expression:
        return ""
    if not is_valid_cron(expression):
        raise PydanticCustomError(
            "invalid_cron", "invalid cron expression (use 5 fields: min hour day month weekday)"
        )
    if shortest_interval(expression) < MIN_INTERVAL:
        raise PydanticCustomError("cron_interval_too_short", "cron expression must not run more than once per hour")
    return expression


def _aware(value: datetime | None) -> datetime | None:
    if value is not None and timezone.is_naive(value):
        return timezone.make_aware(value)
    return value


# ---------- Agentes ----------


class CreatorOut(Schema):
    id: int
    name: str

    @staticmethod
    def resolve_name(obj) -> str:
        return obj.name or ""


class DocumentOut(Schema):
    id: int
    name: str
    size: int


class AgentOut(ModelSchema):
    documents: list[DocumentOut]
    created_by: CreatorOut | None
    category: CategoryOut | None

    class Meta:
        model = WritingAgent
        fields = [
            "id", "name", "description", "instructions", "language", "topics", "default_tags",
            "target_words", "provider", "model", "effort", "use_web_search", "publish_mode", "flow_only",
            "cron_expression", "next_run_at", "is_active", "created_at", "updated_at",
            "consecutive_failures", "paused_at", "paused_reason", "paused_link",
        ]


class AgentIn(Schema):
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=300)
    instructions: str = Field(min_length=1)
    language: str = Field(default="pt-BR", min_length=2, max_length=16)
    topics: list[str] = []
    category_id: int | None = None
    default_tags: list[str] = []
    target_words: int = Field(default=1200, ge=300, le=5000)
    provider: ProviderName = "anthropic"
    model: str | None = Field(default=None, max_length=100, description="vazio = modelo padrão do provedor")
    effort: AgentEffort = "high"
    use_web_search: bool = True
    publish_mode: PublishMode = "review"
    flow_only: bool = False
    cron_expression: str = ""
    is_active: bool = True

    @model_validator(mode="after")
    def _validate(self) -> Self:
        self.name = " ".join(self.name.split())
        self.description = self.description.strip()
        self.instructions = self.instructions.strip()
        if not self.name or not self.instructions:
            raise ValueError("name and instructions cannot be blank")
        self.topics = _clean_topics(self.topics)
        self.default_tags = _clean_tags(self.default_tags)
        self.cron_expression = _clean_cron(self.cron_expression)
        if self.cron_expression and not self.topics and not self.flow_only:
            raise PydanticCustomError(
                "recurring_needs_topics", "recurring agents (cron_expression) need at least one topic"
            )
        self.model = (self.model or "").strip() or default_model(self.provider)
        if not is_valid_model(self.provider, self.model):
            raise PydanticCustomError(
                "invalid_model", "model '{model}' is not a valid {provider} model id",
                {"model": self.model, "provider": self.provider},
            )
        return self


class AgentWithDocuments(AgentIn):
    remove_ids: list[int] = Field(default_factory=list, max_length=10)


class AgentPatch(Schema):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=300)
    instructions: str | None = Field(default=None, min_length=1)
    language: str | None = Field(default=None, min_length=2, max_length=16)
    topics: list[str] | None = None
    category_id: int | None = None
    default_tags: list[str] | None = None
    target_words: int | None = Field(default=None, ge=300, le=5000)
    provider: ProviderName | None = None
    model: str | None = Field(default=None, max_length=100)
    effort: AgentEffort | None = None
    use_web_search: bool | None = None
    publish_mode: PublishMode | None = None
    flow_only: bool | None = None
    cron_expression: str | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def _validate(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("at least one field must be provided")
        nullable = {"category_id"}
        for name in self.model_fields_set - nullable:
            if getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        # atribuir marca o campo como "set" no pydantic v2: só normaliza o que veio
        if self.name is not None:
            self.name = " ".join(self.name.split())
            if not self.name:
                raise ValueError("name cannot be blank")
        if self.instructions is not None:
            self.instructions = self.instructions.strip()
            if not self.instructions:
                raise ValueError("instructions cannot be blank")
        if self.description is not None:
            self.description = self.description.strip()
        if self.topics is not None:
            self.topics = _clean_topics(self.topics)
        if self.default_tags is not None:
            self.default_tags = _clean_tags(self.default_tags)
        if self.cron_expression is not None:
            self.cron_expression = _clean_cron(self.cron_expression)
        if self.model is not None:
            self.model = self.model.strip()
            if not self.model:
                raise ValueError("model cannot be blank")
        # o par provider/model é validado no service, que conhece o valor atual do agente
        return self


class ProviderCatalogOut(Schema):
    provider: str
    label: str
    default_model: str
    models: list[str]
    pattern: str  # regex do id do modelo (a mesma que o backend valida)
    has_credential: bool


# ---------- Jobs ----------


class ArticleRefOut(ModelSchema):
    class Meta:
        model = Article
        fields = ["id", "slug", "title", "status", "published_at"]


class JobOut(ModelSchema):
    created_by: CreatorOut | None
    agent_id: int
    agent_name: str
    article: ArticleRefOut | None

    @staticmethod
    def resolve_agent_name(obj) -> str:
        return obj.agent.name  # o queryset dos services já faz select_related("agent")

    class Meta:
        model = GenerationJob
        fields = [
            "id", "trigger", "topic", "scheduled_for", "publish_at", "status", "attempts", "error",
            "input_tokens", "output_tokens", "model_used", "started_at", "finished_at", "created_at",
        ]


class JobIn(Schema):
    topic: str = Field(default="", max_length=300)
    scheduled_for: datetime | None = Field(default=None, description="vazio = executar agora")
    publish_at: datetime | None = Field(default=None, description="só para agentes com publish_mode=publish")

    @model_validator(mode="after")
    def _validate(self) -> Self:
        self.topic = " ".join(self.topic.split())
        if self.scheduled_for is not None:
            self.scheduled_for = _aware(self.scheduled_for)
            if self.scheduled_for < timezone.now() - timedelta(minutes=5):
                raise ValueError("scheduled_for cannot be in the past")
        if self.publish_at is not None:
            self.publish_at = _aware(self.publish_at)
            if self.publish_at < (self.scheduled_for or timezone.now()):
                raise ValueError("publish_at must be after scheduled_for")
        return self


class JobFilters(Schema):
    status: JobStatus | None = None
    agent_id: int | None = None


def normalize_domain(value: str) -> str:
    value = value.strip().lower()
    try:
        parsed = urlsplit(value if "://" in value or value.startswith("//") else "//" + value)
        if parsed.scheme not in ("", "http", "https") or parsed.username is not None or parsed.port is not None:
            raise ValueError
        domain = (parsed.hostname or "").removeprefix("www.").removesuffix(".")
        DomainNameValidator()(domain)
        return domain
    except (ValueError, ValidationError) as exc:
        raise ServiceError("invalid domain", code="invalid_domain", field="domains") from exc


class SourcePatch(Schema):
    name: str | None = Field(None, max_length=100)
    domains: list[str] | None = None
    aliases: list[str] | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def validate_source(self) -> Self:
        if "domains" in self.model_fields_set:
            if not self.domains:
                raise ServiceError("at least one domain is required", code="invalid_domain", field="domains")
            self.domains = list(dict.fromkeys(normalize_domain(value) for value in self.domains))
        if any(getattr(self, key) is None for key in self.model_fields_set):
            raise ValueError("source fields cannot be null")
        if self.name is not None:
            self.name = self.name.strip()
            if not self.name:
                raise ValueError("name cannot be empty")
        if self.aliases is not None:
            self.aliases = list(dict.fromkeys(alias.strip() for alias in self.aliases if alias.strip()))
        return self


class SourceIn(SourcePatch):
    name: str = Field(max_length=100)
    domains: list[str]
    aliases: list[str] = Field(default_factory=list)
    is_active: bool = True


class SourceOut(ModelSchema):
    domains: list[str]
    aliases: list[str]

    class Meta:
        model = SourceRule
        fields = ["id", "name", "domains", "aliases", "is_active", "created_at", "updated_at"]
