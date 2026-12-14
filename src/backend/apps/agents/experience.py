"""Material factual de cases publicados e da base de conhecimento do agente."""

import re

from django.contrib.postgres.search import SearchQuery, SearchRank, SearchVector
from django.utils import timezone
from pgvector.django import CosineDistance

from apps.agents.knowledge import retrieve
from apps.articles.embeddings import embed_query
from apps.testimonials.models import Testimonial


def _published_cases():
    return Testimonial.objects.filter(
        status=Testimonial.Status.PUBLISHED,
        published_at__lte=timezone.now(),
    )


def _semantic_cases(topic: str, queryset):
    indexed = queryset.filter(embedding__isnull=False)
    if not indexed.exists():
        return []
    vector = embed_query(topic)
    if vector is None:
        return []
    return list(
        indexed.order_by(CosineDistance("embedding", vector), "position", "-published_at", "-id")[:3]
    )


def _textual_cases(topic: str, queryset):
    # OR de palavras isoladas, no mesmo formato seguro usado pela base de conhecimento.
    terms = dict.fromkeys(re.findall(r"[^\W_]+", topic.lower()))
    words = [term for term in terms if 2 <= len(term) <= 64][:32]
    if not words:
        return []
    query = SearchQuery(" | ".join(words), search_type="raw", config="portuguese")
    vector = SearchVector(
        "title",
        "quote",
        "content",
        "company",
        "customer_name",
        "role",
        "highlight",
        "highlight_label",
        config="portuguese",
    )
    return list(
        queryset.annotate(search=vector, rank=SearchRank(vector, query, cover_density=True))
        .filter(search=query)
        .order_by("-rank", "position", "-published_at", "-id")[:3]
    )


def _case_data(case) -> dict:
    return {
        "company": case.company,
        "customer_name": case.customer_name,
        "role": case.role,
        "highlight": case.highlight,
        "highlight_label": case.highlight_label,
        "quote": case.quote[:400],
        "url": f"/clientes/{case.slug}",
    }


def experience_material(topic: str, agent_id: int) -> list[dict]:
    """Devolve até três cases e os trechos recuperados da base, todos como dados heterogêneos."""
    cases = _published_cases()
    selected = _semantic_cases(topic, cases) or _textual_cases(topic, cases)
    return [
        *(_case_data(case) for case in selected),
        *retrieve(agent_id, topic),
    ]
