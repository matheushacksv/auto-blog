import hashlib
from types import SimpleNamespace as NS

import pytest

from apps.articles import embeddings
from apps.articles.embeddings import (
    EMBEDDING_MODEL,
    OpenAIEmbedder,
    embed_query,
    embedding_status,
    find_duplicate_article,
    index_embeddings,
)
from apps.articles.services import internal_link_candidates
from conftest import embedding

pytestmark = pytest.mark.django_db


def test_index_embeddings_by_hash_batch_and_noop(article_factory, testimonial_factory, fake_embedder):
    article = article_factory("Artigo", excerpt="Resumo", content="conteúdo inicial")
    case = testimonial_factory("Cliente", title="Case", quote="Depoimento", content="História")
    article_factory("Rascunho", published=False)
    testimonial_factory("Rascunho", published=False)

    assert index_embeddings(batch=1) == 1
    article.refresh_from_db()
    case.refresh_from_db()
    expected = hashlib.sha256("ArtigoResumoconteúdo inicial".encode()).hexdigest()
    assert article.embedding_hash == expected
    assert list(article.embedding) == pytest.approx(embedding(1, 0))
    assert case.embedding is None

    assert index_embeddings(batch=1) == 1
    case.refresh_from_db()
    assert case.embedding is not None and case.embedding_hash
    assert index_embeddings() == 0
    assert len(fake_embedder.calls) == 2

    article.content = "conteúdo alterado"
    article.save()
    assert index_embeddings() == 1
    article.refresh_from_db()
    assert article.embedding_hash != expected


def test_index_and_query_are_noop_without_openai_key(article_factory, testimonial_factory, monkeypatch):
    article_factory()
    testimonial_factory()
    monkeypatch.setattr(
        embeddings,
        "get_embedder",
        lambda: pytest.fail("the embedder must not be constructed without a credential"),
    )
    embed_query.cache_clear()
    assert embeddings.enabled() is False
    assert index_embeddings() == 0
    assert embed_query("tema") is None


def test_embed_query_uses_process_lru_cache(fake_embedder):
    embed_query.cache_clear()
    first = embed_query("mesma consulta")
    second = embed_query("mesma consulta")
    assert first == second == embedding(1, 0)
    assert fake_embedder.calls == [["mesma consulta"]]


def test_embedding_status_counts_only_live_records(
    article_factory, testimonial_factory, fake_embedder,
):
    article_factory("Indexado", embedding=embedding(1, 0))
    article_factory("Pendente")
    article_factory("Rascunho", published=False, embedding=embedding(1, 0))
    testimonial_factory("Indexado", embedding=embedding(1, 0))
    testimonial_factory("Pendente")
    testimonial_factory("Rascunho", published=False, embedding=embedding(1, 0))

    assert embedding_status() == {
        "enabled": True,
        "articles_indexed": 1,
        "articles_total": 2,
        "cases_indexed": 1,
        "cases_total": 2,
    }


def test_internal_links_use_similarity_with_topic(article_factory, fake_embedder):
    from datetime import timedelta

    from django.utils import timezone

    now = timezone.now()
    article_factory("Longe", embedding=embedding(0, 1), published_at=now)
    article_factory("Perto", embedding=embedding(0.9, 0.1), published_at=now - timedelta(days=1))
    article_factory("Rascunho", published=False, embedding=embedding(1, 0))

    assert internal_link_candidates(topic="tema") == [
        {"title": "Perto", "url": "/artigos/perto"},
        {"title": "Longe", "url": "/artigos/longe"},
    ]


def test_internal_links_fall_back_to_recency_without_key(article_factory):
    from datetime import timedelta

    from django.utils import timezone

    now = timezone.now()
    article_factory("Antigo", embedding=embedding(1, 0), published_at=now - timedelta(days=1))
    article_factory("Recente", embedding=embedding(0, 1), published_at=now)

    assert internal_link_candidates(topic="tema") == [
        {"title": "Recente", "url": "/artigos/recente"},
        {"title": "Antigo", "url": "/artigos/antigo"},
    ]


def test_duplicate_detection_threshold_and_exclusion(article_factory, fake_embedder):
    duplicate = article_factory("Tema repetido", embedding=embedding(1, 0))
    article_factory("Tema distante", embedding=embedding(0, 1))
    article = {"title": "Novo texto", "excerpt": "Resumo", "content": "Conteúdo"}

    assert find_duplicate_article(article) == {
        "title": "Tema repetido",
        "slug": "tema-repetido",
        "similarity": pytest.approx(1.0),
    }
    assert find_duplicate_article(article, exclude_ids={duplicate.pk}) is None


def test_openai_embedder_uses_configured_model_dimensions_and_usage(monkeypatch, fake_embedder):
    calls = {}

    class FakeEmbeddings:
        def create(self, **kwargs):
            calls.update(kwargs)
            return NS(
                data=[NS(index=0, embedding=embedding(0.25, 0.75))],
                usage=NS(prompt_tokens=7),
            )

    class FakeOpenAI:
        def __init__(self, **kwargs):
            calls["client"] = kwargs
            self.embeddings = FakeEmbeddings()

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return None

    monkeypatch.setattr(embeddings, "OpenAI", FakeOpenAI)
    result = OpenAIEmbedder().embed(["texto"])

    assert result.vectors == [embedding(0.25, 0.75)]
    assert result.input_tokens == 7
    assert calls["model"] == EMBEDDING_MODEL
    assert calls["input"] == ["texto"]
    assert calls["dimensions"] == 1536
    assert calls["client"]["max_retries"] == 0
