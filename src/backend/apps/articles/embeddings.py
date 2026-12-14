"""Indexação e busca semântica com embeddings OpenAI e pgvector."""

import hashlib
import logging
from dataclasses import dataclass
from functools import lru_cache
from itertools import chain, islice
from typing import Protocol

from django.conf import settings
from django.utils import timezone
from django.utils.module_loading import import_string
from openai import OpenAI, OpenAIError
from pgvector.django import CosineDistance

from apps.articles.models import Article
from apps.credentials.services import get_api_key, has_credential
from apps.testimonials.models import Testimonial
from core.permissions import ensure_staff

logger = logging.getLogger(__name__)

EMBEDDING_MODEL = "text-embedding-3-small"
EMBEDDING_BATCH_SIZE = 20
DUPLICATE_SIMILARITY = 0.92
_MAX_WORDS = 6000


@dataclass(frozen=True)
class EmbeddingResult:
    vectors: list[list[float]]
    input_tokens: int = 0


class Embedder(Protocol):
    def embed(self, texts: list[str]) -> EmbeddingResult: ...


class EmbeddingError(Exception):
    pass


def get_embedder() -> Embedder:
    return import_string(settings.EMBEDDING_EMBEDDER)()


def enabled() -> bool:
    """A busca semântica é opcional e usa a credencial OpenAI já compartilhada pelo blog."""
    return has_credential("openai")


class OpenAIEmbedder:
    def embed(self, texts: list[str]) -> EmbeddingResult:
        if not texts:
            return EmbeddingResult([])
        try:
            with OpenAI(api_key=get_api_key("openai"), max_retries=0, timeout=60) as client:
                response = client.embeddings.create(
                    model=EMBEDDING_MODEL,
                    input=texts,
                    dimensions=settings.EMBEDDING_DIMENSIONS,
                )
        except OpenAIError as exc:
            raise EmbeddingError("OpenAI embedding request failed") from exc
        data = sorted(response.data, key=lambda item: item.index)
        tokens = int(response.usage.prompt_tokens) if response.usage else 0
        return EmbeddingResult([list(item.embedding) for item in data], input_tokens=tokens)


def _value(item, key: str) -> str:
    value = item.get(key) if isinstance(item, dict) else getattr(item, key, "")
    return str(value or "")


def _hash(title: str, excerpt: str, content: str) -> str:
    return hashlib.sha256(f"{title}{excerpt}{content[:8000]}".encode("utf-8")).hexdigest()


def article_hash(article) -> str:
    return _hash(_value(article, "title"), _value(article, "excerpt"), _value(article, "content"))


def _case_title(case) -> str:
    return case.title or case.company or case.customer_name


def testimonial_hash(case) -> str:
    return _hash(_case_title(case), case.quote, case.content)


def _text(title: str, excerpt: str, content: str) -> str:
    body = " ".join(content.split()[:_MAX_WORDS])
    return "\n".join(part.strip() for part in (title, excerpt, body) if part.strip())


def article_text(article) -> str:
    return _text(_value(article, "title"), _value(article, "excerpt"), _value(article, "content"))


def testimonial_text(case) -> str:
    return _text(_case_title(case), case.quote, case.content)


def _published(model):
    return model.objects.filter(status=model.Status.PUBLISHED, published_at__lte=timezone.now())


def _stale_articles():
    for article in _published(Article).order_by("pk").iterator():
        digest = article_hash(article)
        if article.embedding is None or article.embedding_hash != digest:
            yield article, digest, article_text(article)


def _stale_testimonials():
    for case in _published(Testimonial).order_by("pk").iterator():
        digest = testimonial_hash(case)
        if case.embedding is None or case.embedding_hash != digest:
            yield case, digest, testimonial_text(case)


def _valid_result(result: EmbeddingResult, expected: int) -> bool:
    return len(result.vectors) == expected and all(
        len(vector) == settings.EMBEDDING_DIMENSIONS for vector in result.vectors
    )


def _log_usage(tokens: int, items: int) -> None:
    # O painel atual só possui registros de jobs/etapas. Até haver um registro próprio,
    # o consumo de embeddings fica auditável no log do worker.
    logger.info(
        "embedding usage model=%s input_tokens=%s output_tokens=0 items=%s",
        EMBEDDING_MODEL,
        tokens,
        items,
    )


def index_embeddings(batch: int = EMBEDDING_BATCH_SIZE) -> int:
    """Indexa no máximo `batch` registros desatualizados, sem exigir OpenAI configurada."""
    if batch <= 0 or not enabled():
        return 0
    pending = list(islice(chain(_stale_articles(), _stale_testimonials()), batch))
    if not pending:
        return 0
    try:
        result = get_embedder().embed([text for _, _, text in pending])
    except Exception as exc:  # o recurso opcional nunca pode derrubar o worker
        logger.warning("embedding indexing skipped: %s", exc)
        return 0
    if not _valid_result(result, len(pending)):
        logger.error("embedder returned an invalid batch for %s records", len(pending))
        return 0
    for (instance, digest, _), vector in zip(pending, result.vectors, strict=True):
        instance.embedding = vector
        instance.embedding_hash = digest
        instance.save(update_fields=["embedding", "embedding_hash"])
    _log_usage(result.input_tokens, len(pending))
    return len(pending)


@lru_cache(maxsize=256)
def _cached_embed_query(text: str) -> list[float] | None:
    try:
        result = get_embedder().embed([text])
    except Exception as exc:  # busca textual/recência continua disponível
        logger.warning("query embedding unavailable: %s", exc)
        return None
    if not _valid_result(result, 1):
        logger.error("embedder returned an invalid query embedding")
        return None
    _log_usage(result.input_tokens, 1)
    return result.vectors[0]


def embed_query(text: str) -> list[float] | None:
    if not text.strip() or not enabled():
        return None
    return _cached_embed_query(text)


# Facilita limpar o cache entre testes e ao trocar a configuração do processo.
embed_query.cache_clear = _cached_embed_query.cache_clear
embed_query.cache_info = _cached_embed_query.cache_info


def find_duplicate_article(article: dict, *, exclude_ids=()) -> dict | None:
    candidates = _published(Article).filter(embedding__isnull=False)
    ids = [pk for pk in exclude_ids if pk is not None]
    if ids:
        candidates = candidates.exclude(pk__in=ids)
    if not candidates.exists():
        return None
    vector = embed_query(article_text(article))
    if vector is None:
        return None
    nearest = candidates.annotate(distance=CosineDistance("embedding", vector)).order_by("distance").first()
    if nearest is None:
        return None
    similarity = 1 - float(nearest.distance)
    if similarity < DUPLICATE_SIMILARITY:
        return None
    return {"title": nearest.title, "slug": nearest.slug, "similarity": similarity}


def embedding_status() -> dict:
    articles = _published(Article)
    cases = _published(Testimonial)
    return {
        "enabled": enabled(),
        "articles_indexed": articles.filter(embedding__isnull=False).count(),
        "articles_total": articles.count(),
        "cases_indexed": cases.filter(embedding__isnull=False).count(),
        "cases_total": cases.count(),
    }


def embedding_status_service(user) -> dict:
    ensure_staff(user)
    return embedding_status()
