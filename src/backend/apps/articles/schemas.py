from datetime import datetime
from typing import Literal, Self

from django.utils.text import slugify
from ninja import ModelSchema, Schema
from pydantic import Field, HttpUrl, model_validator

from apps.articles.models import Article, Category, Tag
from apps.personas.schemas import PersonaRefOut, persona_focus
from apps.users.schemas import AuthorOut
from core.text import make_excerpt

MAX_TAGS = 10

ArticleStatus = Literal["draft", "review", "published", "archived"]
# filtro staff: "scheduled" = publicado com published_at no futuro (não é um status gravado)
ArticleStatusFilter = Literal["draft", "review", "published", "archived", "scheduled"]
ArticleOrigin = Literal["human", "ai"]
ArticleOrdering = Literal["-published_at", "-updated_at", "-created_at", "title"]


def _clean_tags(tags: list[str] | None) -> list[str] | None:
    if tags is None:
        return None
    seen: dict[str, str] = {}
    for tag in tags:
        name = " ".join(tag.split())
        if name and name.lower() not in seen:
            seen[name.lower()] = name
    if len(seen) > MAX_TAGS:
        raise ValueError(f"at most {MAX_TAGS} tags are allowed")
    return list(seen.values())


def _clean_slug(slug: str | None) -> str | None:
    if slug is None:
        return None
    cleaned = slugify(slug)
    if not cleaned:
        raise ValueError("invalid slug")
    return cleaned


# ---------- Taxonomia ----------


class CategoryOut(ModelSchema):
    class Meta:
        model = Category
        fields = ["id", "name", "slug", "description"]


class CategoryWithCountOut(CategoryOut):
    # Só a listagem de categorias informa a contagem; o CategoryOut aninhado em artigos/agentes não.
    article_count: int = 0


class CategoryIn(Schema):
    name: str = Field(min_length=1, max_length=80)
    description: str = ""

    @model_validator(mode="after")
    def _validate(self) -> Self:
        self.name = " ".join(self.name.split())
        self.description = self.description.strip()
        if not self.name:
            raise ValueError("name cannot be blank")
        return self


class CategoryPatch(Schema):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = None
    slug: str | None = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def _validate(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("at least one field must be provided")
        for field in ("name", "slug", "description"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        # atribuir marca o campo como "set" no pydantic v2: só normaliza o que veio
        if self.name is not None:
            self.name = " ".join(self.name.split())
            if not self.name:
                raise ValueError("name cannot be blank")
        if self.description is not None:
            self.description = self.description.strip()
        if self.slug is not None:
            self.slug = _clean_slug(self.slug)
        return self


class TagOut(ModelSchema):
    class Meta:
        model = Tag
        fields = ["id", "name", "slug"]


# ---------- Artigos ----------


ARTICLE_LIST_FIELDS = [
    "id", "title", "slug", "excerpt", "cover_image_url",
    "reading_time", "status", "origin", "published_at", "refreshed_at",
]


def _article_author(obj):
    if obj.persona is None:
        return obj.author
    persona = obj.persona
    return AuthorOut(
        id=persona.pk, name=persona.name, slug=persona.slug, role=persona.role,
        bio=persona.bio, avatar_url=persona.avatar_url or None, avatar_focus=persona_focus(persona), kind="persona",
    )


class ArticleListOut(ModelSchema):
    author: AuthorOut
    resolve_author = staticmethod(_article_author)
    persona: PersonaRefOut | None
    category: CategoryOut | None
    tags: list[TagOut]
    cover_image_url: str | None = None

    class Meta:
        model = Article
        fields = ARTICLE_LIST_FIELDS + ["created_at", "updated_at"]

    @staticmethod
    def resolve_cover_image_url(obj) -> str | None:
        return obj.cover_image_url or None


# Não herda de ArticleListOut: o Ninja ignora o Meta redefinido em subclasses de ModelSchema.
class ArticleOut(ModelSchema):
    author: AuthorOut
    resolve_author = staticmethod(_article_author)
    persona: PersonaRefOut | None
    category: CategoryOut | None
    tags: list[TagOut]
    cover_image_url: str | None = None

    @staticmethod
    def resolve_cover_image_url(obj) -> str | None:
        return obj.cover_image_url or None

    class Meta:
        model = Article
        fields = ARTICLE_LIST_FIELDS + ["content", "meta_description", "sources", "created_at", "updated_at"]


class ArticleIn(Schema):
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1)
    slug: str | None = Field(default=None, max_length=255)
    excerpt: str | None = Field(default=None, max_length=300)
    meta_description: str | None = Field(default=None, max_length=160)
    cover_image_url: HttpUrl | None = None
    category_id: int | None = None
    persona_id: int | None = None
    tags: list[str] = []
    status: ArticleStatus = "draft"
    origin: ArticleOrigin = "human"
    published_at: datetime | None = None

    @model_validator(mode="after")
    def _validate(self) -> Self:
        self.title = " ".join(self.title.split())
        self.content = self.content.strip()
        if not self.title or not self.content:
            raise ValueError("title and content cannot be blank")
        self.slug = _clean_slug(self.slug)
        self.tags = _clean_tags(self.tags)
        if not self.excerpt:
            self.excerpt = make_excerpt(self.content)
        if not self.meta_description:
            self.meta_description = make_excerpt(self.excerpt, max_length=160)
        if self.published_at and self.status != "published":
            raise ValueError("published_at is only allowed when status is 'published'")
        return self


class ArticlePatch(Schema):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    content: str | None = Field(default=None, min_length=1)
    slug: str | None = Field(default=None, max_length=255)
    excerpt: str | None = Field(default=None, max_length=300)
    meta_description: str | None = Field(default=None, max_length=160)
    cover_image_url: HttpUrl | None = None
    category_id: int | None = None
    persona_id: int | None = None
    tags: list[str] | None = None
    status: ArticleStatus | None = None
    published_at: datetime | None = None

    @model_validator(mode="after")
    def _validate(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("at least one field must be provided")
        for field in ("title", "content", "slug", "tags", "status"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        if self.title is not None:
            self.title = " ".join(self.title.split())
        if self.content is not None:
            self.content = self.content.strip()
        # atribuir marca o campo como "set" no pydantic v2: só normaliza o que veio
        if self.slug is not None:
            self.slug = _clean_slug(self.slug)
        if self.tags is not None:
            self.tags = _clean_tags(self.tags)
        return self


class ArticleFilters(Schema):
    author: str | None = None
    search: str | None = None
    category: str | None = Field(default=None, description="slug da categoria")
    tag: str | None = Field(default=None, description="slug da tag")
    status: ArticleStatusFilter | None = Field(default=None, description="apenas staff")
    origin: ArticleOrigin | None = Field(default=None, description="human ou ai")
    ordering: ArticleOrdering = Field(default="-published_at", description="apenas estes campos são aceitos")


# ---------- Análise (editor) ----------


class AnalyzeIn(Schema):
    """Mesmos limites do ArticleIn, mas aceita campos vazios: o editor analisa enquanto se digita."""

    title: str = Field(default="", max_length=200)
    excerpt: str = Field(default="", max_length=300)
    meta_description: str = Field(default="", max_length=160)
    content: str = ""
    tags: list[str] = []
    slug: str | None = Field(default=None, max_length=255)

    @model_validator(mode="after")
    def _validate(self) -> Self:
        self.title = " ".join(self.title.split())
        self.meta_description = " ".join(self.meta_description.split())
        self.tags = _clean_tags(self.tags)
        self.slug = _clean_slug(self.slug) if self.slug else None
        return self


class AnalysisCheckOut(Schema):
    key: str
    label: str
    status: Literal["ok", "warn", "fail"]
    detail: str
    weight: int


class SlopHitOut(Schema):
    phrase: str
    count: int


class AnalysisSlopOut(Schema):
    hits: list[SlopHitOut]
    penalty: int


class AnalysisFaqOut(Schema):
    question: str


class AnalysisLinksOut(Schema):
    internal: int
    external: int
    broken_internal: list[str]


class ArticleAnalysisOut(Schema):
    score: int
    word_count: int
    reading_minutes: int
    checks: list[AnalysisCheckOut]
    slop: AnalysisSlopOut
    focus_keyword: str | None
    faq: list[AnalysisFaqOut]
    links: AnalysisLinksOut


class VersionAuthorOut(Schema):
    name: str

    @staticmethod
    def resolve_name(obj):
        return obj.name or obj.email


class VersionListOut(Schema):
    number: int
    created_at: datetime
    created_by: VersionAuthorOut | None
    source: str
    note: str
    title: str
    word_count: int
    status: ArticleStatus


class VersionOut(VersionListOut):
    persona_id: int | None
    excerpt: str
    meta_description: str
    content: str
    tags: list[str]
    cover_url: str


class DiffFieldOut(Schema):
    field: str
    before: str | list[str] | int | None
    after: str | list[str] | int | None


class DiffLineOut(Schema):
    op: Literal["equal", "insert", "delete"]
    text: str


class DiffSkipOut(Schema):
    op: Literal["skip"]
    count: int


class DiffStatsOut(Schema):
    added: int
    removed: int


class VersionDiffOut(Schema):
    from_: int = Field(alias="from")
    to: int | Literal["current"]
    fields: list[DiffFieldOut]
    lines: list[DiffLineOut | DiffSkipOut]
    stats: DiffStatsOut
