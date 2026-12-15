from datetime import datetime
from typing import Self

from django.utils.text import slugify
from ninja import Schema
from pydantic import Field, HttpUrl, model_validator


class AvatarFocus(Schema):
    x: float = Field(default=50, ge=0, le=100)
    y: float = Field(default=50, ge=0, le=100)
    zoom: float = Field(default=1, ge=1, le=3)


def persona_focus(persona) -> AvatarFocus:
    return AvatarFocus(x=persona.avatar_x, y=persona.avatar_y, zoom=persona.avatar_zoom)


class PersonaPatch(Schema):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    slug: str | None = Field(default=None, max_length=100)
    role: str | None = Field(default=None, max_length=100)
    bio: str | None = Field(default=None, max_length=800)
    avatar_url: HttpUrl | None = Field(default=None, max_length=200)
    avatar_focus: AvatarFocus | None = None
    linkedin_url: HttpUrl | None = Field(default=None, max_length=200)
    category_ids: list[int] | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def normalize(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("at least one field must be provided")
        for field in self.model_fields_set - {"avatar_url", "linkedin_url", "slug"}:
            if getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        if self.name is not None:
            self.name = " ".join(self.name.split())
            if not self.name:
                raise ValueError("name cannot be blank")
        if self.slug is not None:
            self.slug = slugify(self.slug)
            if not self.slug:
                raise ValueError("invalid slug")
        return self


class PersonaIn(PersonaPatch):
    name: str = Field(min_length=1, max_length=80)


class CategoryRefOut(Schema):
    id: int
    name: str
    slug: str


class PersonaRefOut(Schema):
    id: int
    name: str
    slug: str
    avatar_url: str | None
    avatar_focus: AvatarFocus

    @staticmethod
    def resolve_avatar_url(obj):
        return obj.avatar_url or None

    @staticmethod
    def resolve_avatar_focus(obj):
        return persona_focus(obj)


class RunPersonaOut(PersonaRefOut):
    role: str


class AuthorProfileOut(RunPersonaOut):
    bio: str
    linkedin_url: str | None

    @staticmethod
    def resolve_linkedin_url(obj):
        return obj.linkedin_url or None


class PersonaOut(AuthorProfileOut):
    categories: list[CategoryRefOut]
    article_count: int
    is_active: bool
    created_at: datetime
    updated_at: datetime


class AuthorListOut(Schema):
    slug: str
    name: str
    updated_at: datetime
