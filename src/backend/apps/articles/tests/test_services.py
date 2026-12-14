from datetime import timedelta

import pytest
from django.contrib.auth.models import AnonymousUser
from django.utils import timezone

from apps.articles import services
from apps.articles.models import Article, Category, Tag
from conftest import embedding
from core.exceptions import Conflict, InvalidData, NotAllowed, NotFound

pytestmark = pytest.mark.django_db
ANON = AnonymousUser()


def create(user, **kw) -> Article:
    return services.create_article_service(user, **{"title": "Post", "content": "conteúdo", **kw})


# ---------- Taxonomia ----------


class TestCategories:
    def test_create(self, staff):
        cat = services.create_category_service(staff, name="Machine Learning", description="ML")
        assert (cat.slug, cat.description) == ("machine-learning", "ML")

    def test_duplicate_is_case_insensitive(self, staff):
        services.create_category_service(staff, name="Python")
        with pytest.raises(Conflict):
            services.create_category_service(staff, name="PYTHON")

    def test_requires_staff(self, reader):
        with pytest.raises(NotAllowed):
            services.create_category_service(reader, name="x")
        assert not Category.objects.exists()

    def test_list_is_ordered_by_name(self, category_factory):
        category_factory("Zeta")
        category_factory("Alfa")
        assert [c.name for c in services.list_categories_service()] == ["Alfa", "Zeta"]


class TestCategoryUpdateDelete:
    def test_update_keeps_slug_unless_sent(self, staff, category_factory):
        category_factory("Python")
        cat = services.update_category_service(staff, "python", name="Python 3", description="d")
        assert (cat.slug, cat.name, cat.description) == ("python", "Python 3", "d")
        assert services.update_category_service(staff, "python", slug="py").slug == "py"

    def test_conflicts(self, staff, category_factory):
        category_factory("Python")
        category_factory("Django")
        with pytest.raises(Conflict):
            services.update_category_service(staff, "python", name="django")
        with pytest.raises(Conflict):
            services.update_category_service(staff, "python", slug="django")

    def test_unknown_and_permissions(self, staff, reader, category_factory):
        category_factory("Python")
        with pytest.raises(NotFound):
            services.update_category_service(staff, "x", name="y")
        with pytest.raises(NotFound):
            services.delete_category_service(staff, "x")
        with pytest.raises(NotAllowed):
            services.update_category_service(reader, "python", name="y")
        with pytest.raises(NotAllowed):
            services.delete_category_service(reader, "python")

    def test_delete_sets_null(self, staff, category_factory, article_factory):
        cat = category_factory("Python")
        article = article_factory("Post", category=cat)
        services.delete_category_service(staff, "python")
        article.refresh_from_db()
        assert article.category is None

    def test_list_counts(self, staff, reader, category_factory, article_factory):
        cat = category_factory("Python")
        article_factory("a", category=cat)
        article_factory("b", category=cat, published=False)
        assert services.list_categories_service()[0].article_count == 1
        assert services.list_categories_service(reader)[0].article_count == 1
        assert services.list_categories_service(staff)[0].article_count == 2


# ---------- Criação ----------


class TestCreateArticle:
    def test_requires_staff(self, reader):
        with pytest.raises(NotAllowed):
            create(reader)
        with pytest.raises(NotAllowed):
            create(ANON)
        assert not Article.objects.exists()

    def test_sets_author_and_derived_fields(self, staff):
        article = create(staff, content="palavra " * 450)
        assert article.author == staff
        assert article.slug == "post"
        assert article.reading_time == 3
        assert article.status == Article.Status.DRAFT
        assert article.published_at is None

    def test_slug_is_unique(self, staff):
        assert [create(staff).slug for _ in range(3)] == ["post", "post-2", "post-3"]

    def test_explicit_slug(self, staff):
        assert create(staff, slug="meu-slug").slug == "meu-slug"
        assert create(staff, slug="meu-slug").slug == "meu-slug-2"

    def test_publishing_sets_published_at_now(self, staff):
        before = timezone.now()
        article = create(staff, status="published")
        assert before <= article.published_at <= timezone.now()

    def test_scheduled_publication_keeps_given_date(self, staff):
        when = timezone.now() + timedelta(days=3)
        assert create(staff, status="published", published_at=when).published_at == when

    def test_tags_are_created_and_reused_case_insensitively(self, staff, tag_factory):
        existing = tag_factory("Django")
        article = create(staff, tags=["django", "IA"])
        assert set(article.tags.all()) == {existing, Tag.objects.get(name="IA")}
        assert Tag.objects.count() == 2

    def test_category(self, staff, category_factory):
        cat = category_factory("Python")
        assert create(staff, category_id=cat.pk).category == cat

    def test_unknown_category(self, staff):
        with pytest.raises(InvalidData, match="category does not exist"):
            create(staff, category_id=9999)
        assert not Article.objects.exists()

    def test_cover_url_is_stored_as_string(self, staff):
        from pydantic import HttpUrl

        assert create(staff, cover_image_url=HttpUrl("https://img.com/a.png")).cover_image_url == "https://img.com/a.png"

    def test_origin_ai(self, staff):
        assert create(staff, origin="ai").origin == Article.Origin.AI


# ---------- Leitura ----------


class TestVisibility:
    @pytest.fixture
    def articles(self, article_factory):
        return {
            "published": article_factory("publicado"),
            "draft": article_factory("rascunho", published=False),
            "review": article_factory("revisao", published=False, status=Article.Status.REVIEW),
            "scheduled": article_factory("agendado", published_at=timezone.now() + timedelta(days=1)),
            "archived": article_factory("arquivado", status=Article.Status.ARCHIVED),
        }

    def test_public_sees_only_published_and_past(self, articles, reader):
        for user in (ANON, reader):
            assert [a.slug for a in services.list_articles_service(user)] == ["publicado"]

    def test_staff_sees_everything(self, articles, staff):
        assert services.list_articles_service(staff).count() == len(articles)

    def test_get_hidden_article_is_not_found_for_public(self, articles, staff):
        with pytest.raises(NotFound):
            services.get_article_service(ANON, "rascunho")
        assert services.get_article_service(staff, "rascunho").slug == "rascunho"

    def test_get_unknown(self):
        with pytest.raises(NotFound):
            services.get_article_service(ANON, "nao-existe")

    def test_status_filter_is_staff_only(self, articles, staff, reader):
        assert [a.slug for a in services.list_articles_service(staff, status="review")] == ["revisao"]
        with pytest.raises(NotAllowed):
            services.list_articles_service(reader, status="draft")


class TestInternalLinkCandidates:
    def test_only_live_published_articles_newest_first_with_limit_and_relative_urls(self, article_factory):
        now = timezone.now()
        for index in range(22):
            article_factory(f"Post {index}", published_at=now - timedelta(minutes=index))
        article_factory("Rascunho", published=False)
        article_factory("Agendado", published_at=now + timedelta(days=1))
        article_factory("Arquivado", status=Article.Status.ARCHIVED)

        candidates = services.internal_link_candidates()
        assert len(candidates) == 20
        assert candidates[0] == {"title": "Post 0", "url": "/artigos/post-0"}
        assert candidates[1]["title"] == "Post 1"
        assert candidates[-1]["title"] == "Post 19"
        assert {item["title"] for item in candidates}.isdisjoint({"Post 20", "Post 21", "Rascunho", "Agendado", "Arquivado"})
        assert services.internal_link_candidates(limit=1) == [{"title": "Post 0", "url": "/artigos/post-0"}]


class TestListFilters:
    def test_by_category_tag_and_search(self, article_factory, category_factory, tag_factory):
        py = category_factory("Python")
        dj, ia = tag_factory("Django"), tag_factory("IA")
        article_factory("Intro ao Django", category=py, tags=[dj, ia])
        article_factory("Redes neurais", tags=[ia], excerpt="tudo sobre django também")
        article_factory("Outro")

        slugs = lambda **f: sorted(a.slug for a in services.list_articles_service(ANON, **f))  # noqa: E731
        assert slugs(category="python") == ["intro-ao-django"]
        assert slugs(tag="ia") == ["intro-ao-django", "redes-neurais"]
        assert slugs(search="DJANGO") == ["intro-ao-django", "redes-neurais"]  # título ou excerpt
        assert slugs(category="python", tag="ia") == ["intro-ao-django"]
        assert slugs(tag="inexistente") == []

    def test_ordering_newest_first(self, article_factory):
        now = timezone.now()
        article_factory("velho", published_at=now - timedelta(days=2))
        article_factory("novo", published_at=now - timedelta(hours=1))
        assert [a.slug for a in services.list_articles_service(ANON)] == ["novo", "velho"]

    def test_no_duplicates_when_joining_tags(self, article_factory, tag_factory):
        article_factory("um", tags=[tag_factory("a"), tag_factory("b")])
        assert services.list_articles_service(ANON, search="um").count() == 1


class TestRelated:
    def test_without_embedding_returns_empty(self, article_factory):
        article_factory("base")
        assert services.related_articles_service(ANON, "base") == []

    def test_orders_by_cosine_similarity_and_hides_unpublished(self, article_factory):
        article_factory("base", embedding=embedding(1, 0, 0))
        article_factory("longe", embedding=embedding(0, 0, 1))
        article_factory("perto", embedding=embedding(0.9, 0.1, 0))
        article_factory("medio", embedding=embedding(0.5, 0.5, 0))
        article_factory("rascunho", published=False, embedding=embedding(1, 0, 0))
        article_factory("sem-vetor")

        assert [a.slug for a in services.related_articles_service(ANON, "base")] == ["perto", "medio", "longe"]
        assert len(services.related_articles_service(ANON, "base", limit=1)) == 1

    def test_hidden_base_article_is_not_found(self, article_factory):
        article_factory("rascunho", published=False, embedding=embedding(1))
        with pytest.raises(NotFound):
            services.related_articles_service(ANON, "rascunho")


# ---------- Atualização / remoção ----------


class TestUpdateArticle:
    def test_requires_staff(self, staff, reader):
        create(staff)
        with pytest.raises(NotAllowed):
            services.update_article_service(reader, "post", title="x")

    def test_not_found(self, staff):
        with pytest.raises(NotFound):
            services.update_article_service(staff, "nada", title="x")

    def test_content_change_recalculates_reading_time(self, staff):
        create(staff)
        assert services.update_article_service(staff, "post", content="palavra " * 600).reading_time == 3

    def test_title_change_keeps_slug(self, staff):
        create(staff)
        assert services.update_article_service(staff, "post", title="Outro").slug == "post"

    def test_slug_change_and_conflict(self, staff):
        create(staff)
        create(staff, title="Outro")
        assert services.update_article_service(staff, "post", slug="novo").slug == "novo"
        assert services.update_article_service(staff, "novo", slug="novo").slug == "novo"
        with pytest.raises(InvalidData, match="slug already in use"):
            services.update_article_service(staff, "novo", slug="outro")

    def test_publish_then_republish_keeps_original_date(self, staff):
        create(staff)
        first = services.update_article_service(staff, "post", status="published").published_at
        services.update_article_service(staff, "post", status="draft")
        again = services.update_article_service(staff, "post", status="published").published_at
        assert first is not None and again == first

    def test_published_at_requires_published_status(self, staff):
        create(staff)
        with pytest.raises(InvalidData):
            services.update_article_service(staff, "post", published_at=timezone.now())

    def test_reschedule_published_article(self, staff):
        create(staff, status="published")
        when = timezone.now() + timedelta(days=1)
        assert services.update_article_service(staff, "post", published_at=when).published_at == when

    def test_tags_only_change_when_sent(self, staff):
        create(staff, tags=["a", "b"])
        services.update_article_service(staff, "post", title="x")
        assert Article.objects.get().tags.count() == 2
        services.update_article_service(staff, "post", tags=[])
        assert Article.objects.get().tags.count() == 0

    def test_clear_optional_fields(self, staff, category_factory):
        create(staff, category_id=category_factory().pk, cover_image_url="https://a.com/x.png", excerpt="r")
        article = services.update_article_service(
            staff, "post", category_id=None, cover_image_url=None, excerpt=None
        )
        assert (article.category, article.cover_image_url, article.excerpt) == (None, "", "")


class TestDeleteArticle:
    def test_delete(self, staff):
        create(staff)
        services.delete_article_service(staff, "post")
        assert not Article.objects.exists()

    def test_requires_staff(self, staff, reader):
        create(staff)
        with pytest.raises(NotAllowed):
            services.delete_article_service(reader, "post")
        assert Article.objects.exists()

    def test_not_found(self, staff):
        with pytest.raises(NotFound):
            services.delete_article_service(staff, "nada")
