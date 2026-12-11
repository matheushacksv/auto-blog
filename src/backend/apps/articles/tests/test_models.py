import pytest
from django.db import IntegrityError

from apps.articles.models import Article

pytestmark = pytest.mark.django_db


def test_defaults(article_factory):
    article = article_factory(published=False, status=Article.Status.DRAFT)
    article = Article.objects.get(pk=article.pk)
    assert article.origin == Article.Origin.HUMAN
    assert article.embedding is None
    assert article.reading_time == 1


def test_slug_is_unique_in_db(article_factory):
    article_factory("x", slug="dup")
    with pytest.raises(IntegrityError):
        article_factory("y", slug="dup")


def test_embedding_roundtrip(article_factory, settings):
    vec = [0.5] * settings.EMBEDDING_DIMENSIONS
    article = article_factory(embedding=vec)
    assert list(Article.objects.get(pk=article.pk).embedding) == pytest.approx(vec)


def test_embedding_wrong_dimension_is_rejected(article_factory):
    from django.db import DataError

    with pytest.raises(DataError):
        article_factory(embedding=[1.0, 2.0])


def test_author_is_protected(article_factory, staff):
    from django.db.models import ProtectedError

    article_factory()
    with pytest.raises(ProtectedError):
        staff.delete()


def test_deleting_category_keeps_article(article_factory, category_factory):
    cat = category_factory()
    article = article_factory(category=cat)
    cat.delete()
    article.refresh_from_db()
    assert article.category is None


def test_str(article_factory, category_factory, tag_factory):
    assert str(article_factory("Título")) == "Título"
    assert str(category_factory("Cat")) == "Cat"
    assert str(tag_factory("Tag")) == "Tag"
