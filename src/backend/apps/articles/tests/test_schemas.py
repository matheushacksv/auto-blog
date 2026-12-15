"""Testes unitários dos schemas de artigos (sem banco)."""

from datetime import UTC, datetime

import pytest
from pydantic import ValidationError

from apps.articles.schemas import MAX_TAGS, ArticleFilters, ArticleIn, ArticlePatch, CategoryIn, CategoryPatch


def article_in(**kw) -> ArticleIn:
    return ArticleIn(**{"title": "Título", "content": "Conteúdo", **kw})


class TestArticleIn:
    def test_defaults(self):
        data = article_in()
        assert data.status == "draft"
        assert data.origin == "human"
        assert data.tags == []
        assert data.slug is None
        assert data.published_at is None

    def test_title_and_content_are_normalized(self):
        data = article_in(title="  Olá   Mundo ", content="\n\n texto \n")
        assert data.title == "Olá Mundo"
        assert data.content == "texto"

    @pytest.mark.parametrize("field", ["title", "content"])
    def test_blank_after_strip_is_rejected(self, field):
        with pytest.raises(ValidationError, match="cannot be blank"):
            article_in(**{field: "    "})

    def test_title_max_length(self):
        with pytest.raises(ValidationError):
            article_in(title="x" * 201)

    def test_excerpt_and_meta_description_are_derived_from_content(self):
        data = article_in(content="# Intro\n\n" + "palavra " * 200)
        assert data.excerpt and len(data.excerpt) <= 280
        assert data.meta_description and len(data.meta_description) <= 160
        assert not data.excerpt.startswith("#")

    def test_explicit_excerpt_is_kept_and_feeds_meta_description(self):
        data = article_in(excerpt="Resumo manual")
        assert data.excerpt == "Resumo manual"
        assert data.meta_description == "Resumo manual"

    def test_explicit_meta_description_is_kept(self):
        assert article_in(meta_description="SEO").meta_description == "SEO"

    def test_tags_are_trimmed_and_deduplicated_case_insensitively(self):
        data = article_in(tags=[" Django ", "django", "", "  ", "Machine   Learning", "DJANGO"])
        assert data.tags == ["Django", "Machine Learning"]

    def test_tags_limit(self):
        article_in(tags=[f"t{i}" for i in range(MAX_TAGS)])
        with pytest.raises(ValidationError, match=f"at most {MAX_TAGS} tags"):
            article_in(tags=[f"t{i}" for i in range(MAX_TAGS + 1)])

    def test_slug_is_slugified(self):
        assert article_in(slug="Meu Slug Ção").slug == "meu-slug-cao"

    def test_invalid_slug(self):
        with pytest.raises(ValidationError, match="invalid slug"):
            article_in(slug="!!!")

    @pytest.mark.parametrize("status", ["draft", "review", "published", "archived"])
    def test_valid_status(self, status):
        assert article_in(status=status).status == status

    def test_invalid_status_and_origin(self):
        with pytest.raises(ValidationError):
            article_in(status="deleted")
        with pytest.raises(ValidationError):
            article_in(origin="robot")

    def test_published_at_requires_published_status(self):
        when = datetime(2027, 1, 1, tzinfo=UTC)
        assert article_in(status="published", published_at=when).published_at == when
        with pytest.raises(ValidationError, match="published_at is only allowed"):
            article_in(status="draft", published_at=when)

    def test_cover_image_must_be_url(self):
        assert str(article_in(cover_image_url="https://img.com/a.png").cover_image_url) == "https://img.com/a.png"
        with pytest.raises(ValidationError):
            article_in(cover_image_url="não é url")


class TestArticlePatch:
    def test_requires_at_least_one_field(self):
        with pytest.raises(ValidationError, match="at least one field"):
            ArticlePatch()

    @pytest.mark.parametrize("field", ["title", "content", "slug", "tags", "status"])
    def test_required_model_fields_cannot_be_null(self, field):
        with pytest.raises(ValidationError, match=f"{field} cannot be null"):
            ArticlePatch(**{field: None})

    @pytest.mark.parametrize("field", ["excerpt", "meta_description", "cover_image_url", "category_id"])
    def test_optional_fields_can_be_cleared(self, field):
        assert ArticlePatch(**{field: None}).model_dump(exclude_unset=True) == {field: None}

    def test_only_sent_fields_are_dumped(self):
        """Regressão: normalizar no validator não pode marcar slug/tags como enviados."""
        assert ArticlePatch(title=" Novo  título ").model_dump(exclude_unset=True) == {"title": "Novo título"}

    def test_tags_and_slug_are_normalized_when_sent(self):
        data = ArticlePatch(tags=["A", "a", "B"], slug="Novo Slug")
        assert data.model_dump(exclude_unset=True) == {"tags": ["A", "B"], "slug": "novo-slug"}

    def test_patch_does_not_derive_excerpt(self):
        assert "excerpt" not in ArticlePatch(content="novo").model_dump(exclude_unset=True)


class TestCategoryIn:
    def test_normalizes(self):
        data = CategoryIn(name="  Machine   Learning ", description="  desc ")
        assert (data.name, data.description) == ("Machine Learning", "desc")

    def test_blank_name(self):
        with pytest.raises(ValidationError, match="name cannot be blank"):
            CategoryIn(name="   ")


class TestCategoryPatch:
    def test_only_sent_fields_are_normalized(self):
        patch = CategoryPatch(name="  Machine   Learning ")
        assert patch.model_dump(exclude_unset=True) == {"name": "Machine Learning"}

    def test_slug_is_slugified(self):
        assert CategoryPatch(slug="Meu Slug").slug == "meu-slug"

    @pytest.mark.parametrize("payload", [{}, {"name": "  "}, {"name": None}, {"slug": None}, {"slug": "!!"}, {"description": None}])
    def test_invalid(self, payload):
        with pytest.raises(ValidationError):
            CategoryPatch(**payload)


class TestArticleFilters:
    def test_all_optional(self):
        assert ArticleFilters().model_dump() == {
            "search": None, "category": None, "author": None, "tag": None, "status": None,
            "origin": None, "ordering": "-published_at",
        }

    def test_invalid_status(self):
        with pytest.raises(ValidationError):
            ArticleFilters(status="xpto")

    def test_ordering_allowlist(self):
        assert ArticleFilters(ordering="title").ordering == "title"
        with pytest.raises(ValidationError):
            ArticleFilters(ordering="content")
        with pytest.raises(ValidationError):
            ArticleFilters(origin="bot")
