import math
import re

from django.db.models import Model, QuerySet
from django.utils.text import slugify

WORDS_PER_MINUTE = 200
_MARKDOWN_NOISE = re.compile(r"[#>*_`~\[\]()!|-]+")


def plain_text(markdown: str) -> str:
    return " ".join(_MARKDOWN_NOISE.sub(" ", markdown).split())


def make_excerpt(markdown: str, max_length: int = 280) -> str:
    text = plain_text(markdown)
    if len(text) <= max_length:
        return text
    return text[: max_length - 1].rsplit(" ", 1)[0] + "…"


def reading_time(markdown: str) -> int:
    return max(1, math.ceil(len(plain_text(markdown).split()) / WORDS_PER_MINUTE))


def unique_slug(value: str, queryset: QuerySet, exclude: Model | None = None, max_length: int = 255) -> str:
    base = slugify(value)[: max_length - 8] or "item"
    if exclude is not None:
        queryset = queryset.exclude(pk=exclude.pk)
    slug, n = base, 2
    while queryset.filter(slug=slug).exists():
        slug, n = f"{base}-{n}", n + 1
    return slug
