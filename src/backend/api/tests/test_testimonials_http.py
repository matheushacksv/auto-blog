from datetime import timedelta

import pytest
from django.utils import timezone

from apps.testimonials import models

pytestmark = pytest.mark.django_db

PAYLOAD = {"customer_name": "Ana Souza", "quote": "Ótimo trabalho."}


def names(res):
    return [t["customer_name"] for t in res.json()]


class TestList:
    def test_empty(self, api):
        res = api.get("/testimonials")
        assert res.status_code == 200
        assert res.json() == []

    def test_anonymous_sees_only_published_and_not_future(self, api, testimonial_factory):
        testimonial_factory("publicado")
        testimonial_factory("rascunho", published=False)
        testimonial_factory("futuro", published_at=timezone.now() + timedelta(days=1))
        assert names(api.get("/testimonials")) == ["publicado"]

    def test_ordering_by_position(self, api, testimonial_factory):
        testimonial_factory("c", position=2)
        testimonial_factory("a", position=0)
        testimonial_factory("b", position=1)
        assert names(api.get("/testimonials")) == ["a", "b", "c"]

    def test_reader_does_not_see_drafts(self, reader_api, testimonial_factory):
        testimonial_factory("publicado")
        testimonial_factory("rascunho", published=False)
        assert names(reader_api.get("/testimonials")) == ["publicado"]

    def test_staff_sees_drafts(self, staff_api, testimonial_factory):
        testimonial_factory("publicado")
        testimonial_factory("rascunho", published=False)
        assert sorted(names(staff_api.get("/testimonials"))) == ["publicado", "rascunho"]

    def test_output_shape_and_blank_photo_is_null(self, api, testimonial_factory):
        testimonial_factory("Ana", role="CEO", company="Acme", highlight="+38%", highlight_label="em conversão")
        testimonial_factory("Com foto", photo_url="https://img.com/a.png", position=1)
        first, second = api.get("/testimonials").json()
        assert set(first) == {
            "id", "slug", "customer_name", "role", "company", "quote", "photo_url",
            "highlight", "highlight_label", "title", "cover_image_url", "reading_time",
            "has_story", "status", "position", "published_at",
        }
        assert first["photo_url"] is None
        assert first["highlight"] == "+38%"
        assert second["photo_url"] == "https://img.com/a.png"

    def test_story_fields_in_list_without_content(self, api, testimonial_factory):
        testimonial_factory("Sem história")
        testimonial_factory(
            "Com história", position=1, title="Case", content="## A\n\ntexto", reading_time=1,
            cover_image_url="https://img.com/c.png",
        )
        plain, story = api.get("/testimonials").json()
        assert "content" not in plain and "content" not in story
        assert (plain["has_story"], plain["cover_image_url"], plain["reading_time"]) == (False, None, 0)
        assert (story["has_story"], story["cover_image_url"], story["title"]) == (True, "https://img.com/c.png", "Case")
        assert plain["slug"] == "sem-historia"

    def test_invalid_token_is_unauthorized(self, api):
        assert api.get("/testimonials", headers={"Authorization": "Bearer x"}).status_code == 401


class TestDetail:
    @pytest.mark.parametrize("who", ["api", "reader_api", "staff_api"])
    def test_published_visible_to_everyone(self, request, testimonial_factory, who):
        t = testimonial_factory("Ana", content="## A\n\ntexto", title="Case", cover_image_url="https://img.com/c.png")
        res = request.getfixturevalue(who).get(f"/testimonials/{t.slug}")
        assert res.status_code == 200
        body = res.json()
        assert body["content"] == "## A\n\ntexto"
        assert body["has_story"] is True
        assert body["cover_image_url"] == "https://img.com/c.png"
        assert {"created_at", "updated_at", "slug", "reading_time"} <= set(body)

    @pytest.mark.parametrize(
        ("who", "kind", "expected"),
        [
            ("api", "draft", 404), ("reader_api", "draft", 404), ("staff_api", "draft", 200),
            ("api", "future", 404), ("reader_api", "future", 404), ("staff_api", "future", 200),
        ],
    )
    def test_visibility_matrix(self, request, testimonial_factory, who, kind, expected):
        t = testimonial_factory(published=False) if kind == "draft" else testimonial_factory(
            published_at=timezone.now() + timedelta(days=1)
        )
        res = request.getfixturevalue(who).get(f"/testimonials/{t.slug}")
        assert res.status_code == expected
        if expected == 404:
            assert res.json()["detail"] == "testimonial not found"

    def test_unknown_slug(self, api):
        assert api.get("/testimonials/nao-existe").status_code == 404

    def test_blank_cover_and_no_story(self, api, testimonial_factory):
        t = testimonial_factory()
        body = api.get(f"/testimonials/{t.slug}").json()
        assert (body["cover_image_url"], body["has_story"], body["content"], body["reading_time"]) == (None, False, "", 0)

    def test_invalid_token_is_unauthorized(self, api, testimonial_factory):
        t = testimonial_factory()
        assert api.get(f"/testimonials/{t.slug}", headers={"Authorization": "Bearer x"}).status_code == 401


class TestCreate:
    def test_staff_creates_draft(self, staff_api):
        res = staff_api.post("/testimonials", PAYLOAD)
        assert res.status_code == 201, res.content
        body = res.json()
        assert body["status"] == "draft"
        assert body["published_at"] is None
        assert body["position"] == 0
        assert body["photo_url"] is None
        assert models.Testimonial.objects.count() == 1

    def test_full_payload_normalized(self, staff_api):
        res = staff_api.post(
            "/testimonials",
            {
                **PAYLOAD,
                "customer_name": "  Ana   Souza ",
                "role": "Diretora  comercial",
                "company": "Acme",
                "photo_url": "https://img.com/ana.png",
                "highlight": "+38%",
                "highlight_label": "em conversão",
                "position": 2,
            },
        )
        body = res.json()
        assert res.status_code == 201
        assert body["customer_name"] == "Ana Souza"
        assert body["role"] == "Diretora comercial"
        assert body["photo_url"] == "https://img.com/ana.png"
        assert body["position"] == 2

    def test_slug_generated_with_accents_and_suffix(self, staff_api):
        first = staff_api.post("/testimonials", {**PAYLOAD, "customer_name": "João", "company": "Açaí"}).json()
        second = staff_api.post("/testimonials", {**PAYLOAD, "customer_name": "João", "company": "Açaí"}).json()
        assert (first["slug"], second["slug"]) == ("joao-acai", "joao-acai-2")

    def test_explicit_slug_slugified(self, staff_api):
        assert staff_api.post("/testimonials", {**PAYLOAD, "slug": "Meu Case"}).json()["slug"] == "meu-case"

    def test_explicit_slug_conflict_is_409(self, staff_api, testimonial_factory):
        testimonial_factory(slug="ocupado")
        assert staff_api.post("/testimonials", {**PAYLOAD, "slug": "ocupado"}).status_code == 409
        assert models.Testimonial.objects.count() == 1

    @pytest.mark.parametrize("slug", ["", "   ", "!!!"])
    def test_blank_slug_is_422(self, staff_api, slug):
        assert staff_api.post("/testimonials", {**PAYLOAD, "slug": slug}).status_code == 422

    def test_story_fields_and_reading_time(self, staff_api):
        res = staff_api.post(
            "/testimonials",
            {**PAYLOAD, "title": " Como  X ", "content": "## A\n\n" + "palavra " * 250, "cover_image_url": "https://img.com/c.png"},
        )
        body = res.json()
        assert res.status_code == 201, res.content
        assert (body["title"], body["reading_time"], body["has_story"]) == ("Como X", 2, True)
        assert body["cover_image_url"] == "https://img.com/c.png"

    def test_publishing_sets_published_at(self, staff_api, api):
        res = staff_api.post("/testimonials", {**PAYLOAD, "status": "published"})
        assert res.json()["published_at"] is not None
        assert names(api.get("/testimonials")) == ["Ana Souza"]

    def test_permissions(self, api, reader_api):
        assert api.post("/testimonials", PAYLOAD).status_code == 401
        assert reader_api.post("/testimonials", PAYLOAD).status_code == 403
        assert not models.Testimonial.objects.exists()

    @pytest.mark.parametrize(
        "payload",
        [
            {"customer_name": ""},
            {"customer_name": "   "},
            {"customer_name": "x" * 121},
            {"quote": ""},
            {"quote": "   "},
            {"quote": "x" * 601},
            {"photo_url": "nao-url"},
            {"status": "archived"},
            {"position": -1},
            {"highlight_label": "sem destaque"},
            {"highlight": "x" * 41},
        ],
    )
    def test_validation(self, staff_api, payload):
        assert staff_api.post("/testimonials", {**PAYLOAD, **payload}).status_code == 422
        assert not models.Testimonial.objects.exists()

    def test_missing_required(self, staff_api):
        assert staff_api.post("/testimonials", {"quote": "x"}).status_code == 422


class TestUpdate:
    def test_permissions(self, api, reader_api, testimonial_factory):
        t = testimonial_factory()
        assert api.patch(f"/testimonials/{t.slug}", {"quote": "x"}).status_code == 401
        assert reader_api.patch(f"/testimonials/{t.slug}", {"quote": "x"}).status_code == 403

    def test_only_sent_fields_change(self, staff_api, testimonial_factory):
        t = testimonial_factory(role="CEO", company="Acme", position=4, photo_url="https://img.com/a.png")
        res = staff_api.patch(f"/testimonials/{t.slug}", {"quote": "  novo  "})
        assert res.status_code == 200, res.content
        body = res.json()
        assert body["quote"] == "novo"
        assert (body["role"], body["company"], body["position"]) == ("CEO", "Acme", 4)
        assert body["photo_url"] == "https://img.com/a.png"

    def test_null_photo_clears_it(self, staff_api, testimonial_factory):
        t = testimonial_factory(photo_url="https://img.com/a.png")
        res = staff_api.patch(f"/testimonials/{t.slug}", {"photo_url": None})
        assert res.json()["photo_url"] is None

    def test_publish_sets_published_at(self, staff_api, api, testimonial_factory):
        t = testimonial_factory("rascunho", published=False)
        assert names(api.get("/testimonials")) == []
        res = staff_api.patch(f"/testimonials/{t.slug}", {"status": "published"})
        assert res.json()["published_at"] is not None
        assert names(api.get("/testimonials")) == ["rascunho"]

    def test_unpublish_hides_it(self, staff_api, api, testimonial_factory):
        t = testimonial_factory("visivel")
        staff_api.patch(f"/testimonials/{t.slug}", {"status": "draft"})
        assert names(api.get("/testimonials")) == []

    def test_highlight_label_alone_is_rejected(self, staff_api, testimonial_factory):
        t = testimonial_factory()
        assert staff_api.patch(f"/testimonials/{t.slug}", {"highlight_label": "x"}).status_code == 422

    @pytest.mark.parametrize(
        "payload",
        [{}, {"customer_name": "  "}, {"quote": None}, {"status": "x"}, {"position": -1}, {"photo_url": "nao-url"}],
    )
    def test_validation(self, staff_api, testimonial_factory, payload):
        t = testimonial_factory()
        assert staff_api.patch(f"/testimonials/{t.slug}", payload).status_code == 422

    def test_patch_slug_conflict_and_change(self, staff_api, testimonial_factory):
        a = testimonial_factory("a")
        b = testimonial_factory("b")
        assert staff_api.patch(f"/testimonials/{a.slug}", {"slug": b.slug}).status_code == 409
        res = staff_api.patch(f"/testimonials/{a.slug}", {"slug": "Novo Slug"})
        assert res.json()["slug"] == "novo-slug"
        assert staff_api.patch("/testimonials/novo-slug", {"slug": "  "}).status_code == 422

    def test_patch_content_recomputes_reading_time(self, staff_api, testimonial_factory):
        t = testimonial_factory()
        body = staff_api.patch(f"/testimonials/{t.slug}", {"content": "texto curto"}).json()
        assert (body["reading_time"], body["has_story"]) == (1, True)
        body = staff_api.patch(f"/testimonials/{t.slug}", {"content": "  "}).json()
        assert (body["reading_time"], body["has_story"]) == (0, False)

    def test_null_cover_clears_it(self, staff_api, testimonial_factory):
        t = testimonial_factory(cover_image_url="https://img.com/c.png")
        assert staff_api.patch(f"/testimonials/{t.slug}", {"cover_image_url": None}).json()["cover_image_url"] is None

    def test_not_found(self, staff_api):
        assert staff_api.patch("/testimonials/nao-existe", {"quote": "x"}).status_code == 404


class TestDelete:
    def test_staff_deletes(self, staff_api, testimonial_factory):
        t = testimonial_factory()
        assert staff_api.delete(f"/testimonials/{t.slug}").status_code == 204
        assert not models.Testimonial.objects.exists()

    def test_permissions(self, api, reader_api, testimonial_factory):
        t = testimonial_factory()
        assert api.delete(f"/testimonials/{t.slug}").status_code == 401
        assert reader_api.delete(f"/testimonials/{t.slug}").status_code == 403
        assert models.Testimonial.objects.exists()

    def test_not_found(self, staff_api):
        assert staff_api.delete("/testimonials/nao-existe").status_code == 404
