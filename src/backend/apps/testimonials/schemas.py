from typing import Literal, Self

from django.utils.text import slugify
from ninja import ModelSchema, Schema
from pydantic import Field, HttpUrl, model_validator
from pydantic_core import PydanticCustomError

from apps.testimonials.models import Testimonial

TestimonialStatus = Literal["draft", "published"]

MAX_QUOTE = 600
MAX_PHOTO_URL = 500  # limite da coluna; HttpUrl não carrega max_length
MAX_COVER_URL = 500


def _collapse(value: str) -> str:
    return " ".join(value.split())


def _check_highlight(highlight: str | None, highlight_label: str | None) -> None:
    if highlight_label and not highlight:
        raise PydanticCustomError("highlight_label_requires_highlight", "highlight_label requires highlight")


def _check_photo(url: HttpUrl | None) -> None:
    if url is not None and len(str(url)) > MAX_PHOTO_URL:
        raise ValueError(f"photo_url must have at most {MAX_PHOTO_URL} characters")


def _check_cover(url: HttpUrl | None) -> None:
    if url is not None and len(str(url)) > MAX_COVER_URL:
        raise ValueError(f"cover_image_url must have at most {MAX_COVER_URL} characters")


def _clean_slug(slug: str | None) -> str | None:
    if slug is None:
        return None
    cleaned = slugify(slug)
    if not cleaned:
        raise ValueError("invalid slug")
    return cleaned


class TestimonialOut(ModelSchema):
    photo_url: str | None = None
    cover_image_url: str | None = None
    has_story: bool

    class Meta:
        model = Testimonial
        fields = [
            "id", "slug", "customer_name", "role", "company", "quote", "photo_url",
            "highlight", "highlight_label", "title", "cover_image_url", "reading_time",
            "status", "position", "published_at",
        ]

    @staticmethod
    def resolve_photo_url(obj) -> str | None:
        # o front usa null para "sem foto" (avatar com iniciais)
        return obj.photo_url or None

    @staticmethod
    def resolve_cover_image_url(obj) -> str | None:
        return obj.cover_image_url or None

    @staticmethod
    def resolve_has_story(obj) -> bool:
        # o card só vira link quando há página de case para abrir
        return bool(obj.content)


class TestimonialDetailOut(ModelSchema):
    # ModelSchema ignora Meta herdada/redefinida: declarado de forma independente
    photo_url: str | None = None
    cover_image_url: str | None = None
    has_story: bool

    class Meta:
        model = Testimonial
        fields = [
            "id", "slug", "customer_name", "role", "company", "quote", "photo_url",
            "highlight", "highlight_label", "title", "content", "cover_image_url", "reading_time",
            "status", "position", "published_at", "created_at", "updated_at",
        ]

    @staticmethod
    def resolve_photo_url(obj) -> str | None:
        return obj.photo_url or None

    @staticmethod
    def resolve_cover_image_url(obj) -> str | None:
        return obj.cover_image_url or None

    @staticmethod
    def resolve_has_story(obj) -> bool:
        return bool(obj.content)


class TestimonialIn(Schema):
    customer_name: str = Field(min_length=1, max_length=120)
    slug: str | None = Field(default=None, max_length=255)
    role: str = Field(default="", max_length=120)
    company: str = Field(default="", max_length=120)
    quote: str = Field(min_length=1)
    photo_url: HttpUrl | None = None
    highlight: str = Field(default="", max_length=40)
    highlight_label: str = Field(default="", max_length=80)
    title: str = Field(default="", max_length=160)
    content: str = ""
    cover_image_url: HttpUrl | None = None
    status: TestimonialStatus = "draft"
    position: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def _validate(self) -> Self:
        self.customer_name = _collapse(self.customer_name)
        self.role = _collapse(self.role)
        self.company = _collapse(self.company)
        self.highlight = _collapse(self.highlight)
        self.highlight_label = _collapse(self.highlight_label)
        self.title = _collapse(self.title)
        self.content = self.content.strip()
        self.slug = _clean_slug(self.slug)
        self.quote = self.quote.strip()
        if not self.customer_name or not self.quote:
            raise ValueError("customer_name and quote cannot be blank")
        if len(self.quote) > MAX_QUOTE:
            raise ValueError(f"quote must have at most {MAX_QUOTE} characters")
        _check_photo(self.photo_url)
        _check_cover(self.cover_image_url)
        _check_highlight(self.highlight, self.highlight_label)
        return self


class TestimonialPatch(Schema):
    customer_name: str | None = Field(default=None, min_length=1, max_length=120)
    slug: str | None = Field(default=None, max_length=255)
    role: str | None = Field(default=None, max_length=120)
    company: str | None = Field(default=None, max_length=120)
    quote: str | None = Field(default=None, min_length=1)
    photo_url: HttpUrl | None = None
    highlight: str | None = Field(default=None, max_length=40)
    highlight_label: str | None = Field(default=None, max_length=80)
    title: str | None = Field(default=None, max_length=160)
    content: str | None = None
    cover_image_url: HttpUrl | None = None
    status: TestimonialStatus | None = None
    position: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def _validate(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("at least one field must be provided")
        # photo_url/cover_image_url aceitam null (removem a imagem); os demais não
        for field in self.model_fields_set - {"photo_url", "cover_image_url"}:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        # atribuir marca o campo como "set" no pydantic v2: só normaliza o que veio
        for field in ("customer_name", "role", "company", "highlight", "highlight_label", "title"):
            if field in self.model_fields_set:
                setattr(self, field, _collapse(getattr(self, field)))
        if "content" in self.model_fields_set:
            self.content = self.content.strip()
        if "slug" in self.model_fields_set:
            self.slug = _clean_slug(self.slug)
        if "quote" in self.model_fields_set:
            self.quote = self.quote.strip()
            if len(self.quote) > MAX_QUOTE:
                raise ValueError(f"quote must have at most {MAX_QUOTE} characters")
        if "customer_name" in self.model_fields_set and not self.customer_name:
            raise ValueError("customer_name cannot be blank")
        if "quote" in self.model_fields_set and not self.quote:
            raise ValueError("quote cannot be blank")
        _check_photo(self.photo_url)
        _check_cover(self.cover_image_url)
        # só o que veio; a regra sobre o estado final é conferida no service
        if "highlight_label" in self.model_fields_set and "highlight" in self.model_fields_set:
            _check_highlight(self.highlight, self.highlight_label)
        return self
