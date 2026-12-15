from datetime import timedelta

import pytest
from django.utils import timezone

from apps.articles.models import Article
from conftest import embedding

pytestmark = pytest.mark.django_db


def new_article(client, **kw):
    return client.post("/articles", {"title": "Olá Mundo", "content": "conteúdo do post", **kw})


class TestCreate:
    def test_staff_creates_with_full_payload(self, staff_api, category_factory):
        cat = category_factory("Python")
        res = new_article(
            staff_api,
            content="# Intro\n\n" + "palavra " * 450,
            category_id=cat.pk,
            tags=["Django", "django", " IA "],
            cover_image_url="https://img.com/capa.png",
            origin="ai",
            status="review",
        )
        assert res.status_code == 201, res.content
        body = res.json()
        assert body["slug"] == "ola-mundo"
        assert body["reading_time"] == 3
        assert body["status"] == "review"
        assert body["origin"] == "ai"
        assert body["category"]["slug"] == "python"
        assert [t["name"] for t in body["tags"]] == ["Django", "IA"]
        assert body["author"] == {
            "id": body["author"]["id"], "name": "Staff", "slug": None, "role": "",
            "bio": "", "avatar_url": None, "avatar_focus": None, "kind": "user",
        }
        assert body["excerpt"] and body["meta_description"]
        assert body["cover_image_url"] == "https://img.com/capa.png"
        assert body["published_at"] is None
        assert "embedding" not in body

    def test_duplicate_title_gets_suffix(self, staff_api):
        new_article(staff_api)
        assert new_article(staff_api).json()["slug"] == "ola-mundo-2"

    def test_permissions(self, api, reader_api):
        assert new_article(api).status_code == 401
        assert new_article(reader_api).status_code == 403
        assert not Article.objects.exists()

    @pytest.mark.parametrize(
        "payload",
        [
            {"title": ""},
            {"content": "   "},
            {"status": "deleted"},
            {"slug": "!!!"},
            {"tags": [f"t{i}" for i in range(11)]},
            {"cover_image_url": "nao-url"},
            {"status": "draft", "published_at": "2027-01-01T00:00:00Z"},
        ],
        ids=["empty-title", "blank-content", "bad-status", "bad-slug", "too-many-tags", "bad-url", "date-on-draft"],
    )
    def test_validation_errors_are_422(self, staff_api, payload):
        assert new_article(staff_api, **payload).status_code == 422
        assert not Article.objects.exists()

    def test_unknown_category_is_422(self, staff_api):
        res = new_article(staff_api, category_id=999)
        assert res.status_code == 422
        assert res.json() == {"detail": "category does not exist", "code": "category_not_found", "field": "category_id"}


class TestList:
    def test_public_list_is_paginated_and_hides_unpublished(self, api, article_factory):
        for i in range(14):
            article_factory(f"pub {i}", published_at=timezone.now() - timedelta(minutes=i + 1))
        article_factory("rascunho", published=False)
        article_factory("agendado", published_at=timezone.now() + timedelta(days=1))

        page1 = api.get("/articles").json()
        assert page1["count"] == 14
        assert len(page1["items"]) == 12
        assert page1["items"][0]["slug"] == "pub-0"
        assert "content" not in page1["items"][0]

        page2 = api.get("/articles", {"page": 2}).json()
        assert [a["slug"] for a in page2["items"]] == ["pub-12", "pub-13"]

    def test_staff_sees_drafts_and_can_filter_status(self, staff_api, article_factory):
        article_factory("pub")
        article_factory("rascunho", published=False)
        assert staff_api.get("/articles").json()["count"] == 2
        res = staff_api.get("/articles", {"status": "draft"}).json()
        assert [a["slug"] for a in res["items"]] == ["rascunho"]

    def test_status_filter_forbidden_for_public(self, api, reader_api):
        assert api.get("/articles", {"status": "draft"}).status_code == 403
        assert reader_api.get("/articles", {"status": "draft"}).status_code == 403

    def test_filters(self, api, article_factory, category_factory, tag_factory):
        ia = tag_factory("IA")
        article_factory("Django rapido", category=category_factory("Python"), tags=[ia])
        article_factory("Redes neurais", tags=[ia])
        article_factory("Outro")

        def slugs(**params):
            return sorted(a["slug"] for a in api.get("/articles", params).json()["items"])

        assert slugs(category="python") == ["django-rapido"]
        assert slugs(tag="ia") == ["django-rapido", "redes-neurais"]
        assert slugs(search="NEURAIS") == ["redes-neurais"]
        assert slugs(category="python", tag="ia") == ["django-rapido"]
        assert slugs(category="inexistente") == []

    def test_invalid_page_is_422(self, api):
        assert api.get("/articles", {"page": 0}).status_code == 422

    def test_staff_sees_scheduled_review_and_archived(self, staff_api, article_factory):
        article_factory("agendado", published_at=timezone.now() + timedelta(days=1))
        article_factory("revisao", published=False, status="review")
        article_factory("arquivado", published=False, status="archived")
        assert staff_api.get("/articles").json()["count"] == 3

    def test_page_size_is_staff_only(self, api, reader_api, staff_api, article_factory):
        for i in range(15):
            article_factory(f"a{i}", published_at=timezone.now() - timedelta(minutes=i + 1))
        assert len(staff_api.get("/articles", {"page_size": 5}).json()["items"]) == 5
        assert len(staff_api.get("/articles", {"page_size": 100}).json()["items"]) == 15
        assert len(staff_api.get("/articles").json()["items"]) == 12
        # não-staff: parâmetro ignorado, continua em 12
        assert len(api.get("/articles", {"page_size": 100}).json()["items"]) == 12
        assert len(reader_api.get("/articles", {"page_size": 3}).json()["items"]) == 12

    @pytest.mark.parametrize("size", [0, 101])
    def test_page_size_out_of_range_is_422(self, staff_api, size):
        assert staff_api.get("/articles", {"page_size": size}).status_code == 422

    def test_origin_filter(self, api, article_factory):
        article_factory("humano")
        article_factory("robo", origin="ai")
        slugs = lambda o: [a["slug"] for a in api.get("/articles", {"origin": o}).json()["items"]]  # noqa: E731
        assert slugs("ai") == ["robo"] and slugs("human") == ["humano"]
        assert api.get("/articles", {"origin": "x"}).status_code == 422

    def test_ordering(self, api, staff_api, article_factory):
        now = timezone.now()
        article_factory("B", published_at=now - timedelta(days=1))
        article_factory("A", published_at=now - timedelta(days=3))
        article_factory("C", published_at=now - timedelta(days=2))
        article_factory("rascunho", published=False)

        def titles(client, ordering=None):
            params = {"ordering": ordering} if ordering else {}
            return [a["title"] for a in client.get("/articles", params).json()["items"]]

        assert titles(api) == ["B", "C", "A"]
        assert titles(staff_api) == ["B", "C", "A", "rascunho"]  # rascunho (sem data) no fim
        assert titles(staff_api, "title") == ["A", "B", "C", "rascunho"]
        assert titles(staff_api, "-created_at")[0] == "rascunho"
        assert titles(staff_api, "-updated_at")[0] == "rascunho"
        assert api.get("/articles", {"ordering": "content"}).status_code == 422


class TestDetail:
    def test_public_published(self, api, article_factory):
        article_factory("post", content="## corpo")
        res = api.get("/articles/post")
        assert res.status_code == 200
        assert res.json()["content"] == "## corpo"
        assert {"created_at", "updated_at", "meta_description"} <= res.json().keys()

    def test_draft_is_404_for_public_but_visible_to_staff(self, api, reader_api, staff_api, article_factory):
        article_factory("rascunho", published=False)
        assert api.get("/articles/rascunho").status_code == 404
        assert reader_api.get("/articles/rascunho").status_code == 404
        assert staff_api.get("/articles/rascunho").status_code == 200

    def test_related(self, api, article_factory):
        article_factory("base", embedding=embedding(1, 0))
        article_factory("perto", embedding=embedding(0.9, 0.1))
        article_factory("longe", embedding=embedding(0, 1))
        res = api.get("/articles/base/related")
        assert res.status_code == 200
        assert [a["slug"] for a in res.json()] == ["perto", "longe"]

    def test_related_of_unknown_is_404(self, api):
        assert api.get("/articles/nada/related").status_code == 404


class TestUpdate:
    def test_partial_update_keeps_other_fields(self, staff_api):
        new_article(staff_api, tags=["a"], excerpt="resumo")
        res = staff_api.patch("/articles/ola-mundo", {"title": "Novo título"})
        assert res.status_code == 200, res.content
        body = res.json()
        assert body["title"] == "Novo título"
        assert body["slug"] == "ola-mundo"
        assert body["excerpt"] == "resumo"
        assert [t["name"] for t in body["tags"]] == ["a"]

    def test_change_slug_via_body(self, staff_api):
        """Regressão: slug no body colidia com o slug da URL (TypeError → 500)."""
        new_article(staff_api)
        res = staff_api.patch("/articles/ola-mundo", {"slug": "Novo Slug"})
        assert res.status_code == 200, res.content
        assert res.json()["slug"] == "novo-slug"
        assert staff_api.get("/articles/novo-slug").status_code == 200
        assert staff_api.get("/articles/ola-mundo").status_code == 404

    def test_slug_conflict_is_422(self, staff_api):
        new_article(staff_api)
        new_article(staff_api, title="Outro")
        assert staff_api.patch("/articles/outro", {"slug": "ola-mundo"}).status_code == 422

    def test_publish_flow(self, api, staff_api):
        new_article(staff_api)
        assert api.get("/articles/ola-mundo").status_code == 404
        res = staff_api.patch("/articles/ola-mundo", {"status": "published"})
        assert res.json()["published_at"] is not None
        assert api.get("/articles/ola-mundo").status_code == 200

    @pytest.mark.parametrize("payload", [{}, {"title": None}, {"tags": None}, {"status": "xpto"}])
    def test_invalid_patch_is_422(self, staff_api, payload):
        new_article(staff_api)
        assert staff_api.patch("/articles/ola-mundo", payload).status_code == 422

    def test_permissions_and_not_found(self, api, reader_api, staff_api):
        new_article(staff_api)
        assert api.patch("/articles/ola-mundo", {"title": "x"}).status_code == 401
        assert reader_api.patch("/articles/ola-mundo", {"title": "x"}).status_code == 403
        assert staff_api.patch("/articles/nada", {"title": "x"}).status_code == 404


class TestDelete:
    def test_delete(self, staff_api):
        new_article(staff_api)
        res = staff_api.delete("/articles/ola-mundo")
        assert res.status_code == 204
        assert res.content == b""
        assert staff_api.delete("/articles/ola-mundo").status_code == 404

    def test_permissions(self, api, reader_api, staff_api):
        new_article(staff_api)
        assert api.delete("/articles/ola-mundo").status_code == 401
        assert reader_api.delete("/articles/ola-mundo").status_code == 403
        assert Article.objects.exists()
