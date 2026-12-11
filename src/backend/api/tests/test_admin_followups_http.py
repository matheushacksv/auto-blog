"""Ajustes para o painel admin: catálogo, retry, filtros, URLs nulas, detalhe de depoimento, códigos de erro."""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.agents.catalog import PROVIDERS
from apps.articles.models import Article, Tag
from apps.testimonials.models import Testimonial

pytestmark = pytest.mark.django_db


def new_article(client, **kw):
    return client.post("/articles", {"title": "Olá Mundo", "content": "conteúdo do post", **kw})


def future():
    return (timezone.now() + timedelta(days=3)).isoformat()


class TestProviderCatalog:
    def test_includes_pattern_and_models(self, staff_api):
        body = {p["provider"]: p for p in staff_api.get("/agents/providers").json()}
        for key, provider in PROVIDERS.items():
            assert body[key]["pattern"] == provider["pattern"].pattern
            assert body[key]["models"] == provider["models"]


class TestJobRetryKeepsSchedule:
    def test_cancelled_future_job_stays_scheduled(self, staff_api, job_factory):
        when = timezone.now() + timedelta(days=2)
        job = job_factory(scheduled_for=when)
        staff_api.post(f"/jobs/{job.pk}/cancel")
        res = staff_api.post(f"/jobs/{job.pk}/retry")
        assert res.status_code == 200
        job.refresh_from_db()
        assert job.status == "pending" and job.scheduled_for == when

    def test_past_job_runs_now(self, staff_api, job_factory):
        job = job_factory(scheduled_for=timezone.now() - timedelta(days=2), status="failed")
        before = timezone.now()
        assert staff_api.post(f"/jobs/{job.pk}/retry").status_code == 200
        job.refresh_from_db()
        assert job.scheduled_for >= before

    def test_not_retryable_error_code(self, staff_api, job_factory):
        job = job_factory()
        res = staff_api.post(f"/jobs/{job.pk}/retry")
        assert res.status_code == 409
        assert res.json()["code"] == "job_not_retryable"


class TestArticleListAdditions:
    def test_timestamps_and_null_cover(self, staff_api, article_factory):
        article_factory(cover_image_url="")
        item = staff_api.get("/articles").json()["items"][0]
        assert item["cover_image_url"] is None
        assert item["created_at"] and item["updated_at"]

    def test_detail_cover_null_when_blank_and_value_otherwise(self, staff_api, api):
        res = new_article(staff_api)
        assert res.json()["cover_image_url"] is None
        res = new_article(staff_api, cover_image_url="https://img.com/a.png", status="published")
        assert res.json()["cover_image_url"] == "https://img.com/a.png"
        assert api.get(f"/articles/{res.json()['slug']}").json()["cover_image_url"] == "https://img.com/a.png"

    def test_status_scheduled_filter(self, staff_api, api, article_factory):
        live = article_factory("Ao vivo")
        later = article_factory("Agendado", published_at=timezone.now() + timedelta(days=1))
        article_factory("Rascunho", published=False)
        slugs = lambda q: {a["slug"] for a in staff_api.get(f"/articles?status={q}").json()["items"]}  # noqa: E731
        assert slugs("scheduled") == {later.slug}
        assert slugs("published") == {live.slug, later.slug}  # published segue sendo o status gravado

    def test_scheduled_filter_is_staff_only(self, api, reader_api):
        assert api.get("/articles?status=scheduled").status_code in (401, 403)
        assert reader_api.get("/articles?status=scheduled").status_code == 403


class TestTestimonialDetailResponses:
    PAYLOAD = {"customer_name": "Ana", "quote": "ótimo", "content": "história completa"}

    def test_post_and_patch_return_detail(self, staff_api):
        res = staff_api.post("/testimonials", self.PAYLOAD)
        assert res.status_code == 201
        body = res.json()
        assert body["content"] == "história completa" and body["created_at"] and body["updated_at"]
        res = staff_api.patch(f"/testimonials/{body['slug']}", {"quote": "novo"})
        assert res.json()["content"] == "história completa" and res.json()["quote"] == "novo"


class TestErrorCodes:
    def test_body_omits_none_keys(self, staff_api):
        res = staff_api.get("/articles/nao-existe")
        assert res.json() == {"detail": "article not found", "code": "article_not_found"}

    def test_testimonial_slug_conflict(self, staff_api, testimonial_factory):
        other = testimonial_factory("Outro")
        res = staff_api.post("/testimonials", {"customer_name": "Ana", "quote": "x", "slug": other.slug})
        assert res.status_code == 409
        assert res.json() == {"detail": "slug already in use", "code": "slug_conflict", "field": "slug"}

    def test_category_name_and_slug_conflict(self, staff_api, category_factory):
        category_factory("Python")
        other = category_factory("Go")
        res = staff_api.post("/categories", {"name": "python"})
        assert res.status_code == 409 and res.json()["code"] == "name_conflict" and res.json()["field"] == "name"
        res = staff_api.patch(f"/categories/{other.slug}", {"slug": "python"})
        assert res.status_code == 409 and res.json()["code"] == "slug_conflict"

    def test_article_slug_conflict(self, staff_api, article_factory):
        article_factory("Um")
        two = article_factory("Dois")
        res = staff_api.patch(f"/articles/{two.slug}", {"slug": "um"})
        assert res.status_code == 422 and res.json()["code"] == "slug_conflict"

    def test_agent_name_conflict_and_job_not_cancellable(self, staff_api, agent_factory, job_factory):
        agent = agent_factory("Agente")
        res = staff_api.post("/agents", {"name": "agente", "instructions": "x"})
        assert res.status_code == 409 and res.json()["code"] == "name_conflict"
        job = job_factory(agent=agent, status="failed")
        res = staff_api.post(f"/jobs/{job.pk}/cancel")
        assert res.status_code == 409 and res.json()["code"] == "job_not_cancellable"

    def test_staff_required(self, reader_api):
        res = reader_api.get("/agents")
        assert res.status_code == 403 and res.json()["code"] == "staff_required"

    def test_schema_errors_use_pydantic_type_as_code(self, staff_api):
        base = {"name": "A", "instructions": "x"}
        res = staff_api.post("/agents", {**base, "cron_expression": "nope"})
        assert res.status_code == 422 and res.json()["detail"][0]["type"] == "invalid_cron"
        res = staff_api.post("/agents", {**base, "cron_expression": "* * * * *", "topics": ["a"]})
        assert res.json()["detail"][0]["type"] == "cron_interval_too_short"
        res = staff_api.post("/agents", {**base, "cron_expression": "0 9 * * *"})
        assert res.json()["detail"][0]["type"] == "recurring_needs_topics"
        res = staff_api.post("/agents", {**base, "model": "gpt-x"})
        assert res.json()["detail"][0]["type"] == "invalid_model"
        res = staff_api.post("/testimonials", {"customer_name": "A", "quote": "x", "highlight_label": "l"})
        assert res.json()["detail"][0]["type"] == "highlight_label_requires_highlight"

    def test_patch_highlight_label_requires_highlight_code(self, staff_api, testimonial_factory):
        t = testimonial_factory(highlight="")
        res = staff_api.patch(f"/testimonials/{t.slug}", {"highlight_label": "rótulo"})
        assert res.status_code == 422
        assert res.json() == {
            "detail": "highlight_label requires highlight",
            "code": "highlight_label_requires_highlight",
            "field": "highlight_label",
        }

    def test_invalid_image_code(self, staff_api):
        from django.core.files.uploadedfile import SimpleUploadedFile
        from django.test.client import MULTIPART_CONTENT

        upload = SimpleUploadedFile("a.png", b"not-an-image")
        res = staff_api.post("/media", {"file": upload}, content_type=MULTIPART_CONTENT)
        assert res.status_code == 422
        assert res.json()["code"] == "invalid_image" and res.json()["field"] == "file"


class TestPublishedAtRules:
    def test_schedule_then_clear_publishes_now(self, staff_api):
        slug = new_article(staff_api, status="published", published_at=future()).json()["slug"]
        res = staff_api.patch(f"/articles/{slug}", {"published_at": None})
        assert res.status_code == 200
        assert res.json()["published_at"] <= timezone.now().isoformat()

    def test_clear_on_draft_sets_null(self, staff_api, article_factory):
        a = article_factory("Rasc", published=False, published_at=timezone.now())
        res = staff_api.patch(f"/articles/{a.slug}", {"published_at": None})
        assert res.status_code == 200 and res.json()["published_at"] is None

    def test_date_on_non_published_is_rejected_with_code(self, staff_api, article_factory):
        a = article_factory("Rasc", published=False)
        res = staff_api.patch(f"/articles/{a.slug}", {"published_at": future()})
        assert res.status_code == 422
        assert res.json()["code"] == "published_at_requires_published"

    def test_unpublish_keeps_date(self, staff_api, article_factory):
        a = article_factory("Pub")
        before = a.published_at
        res = staff_api.patch(f"/articles/{a.slug}", {"status": "draft"})
        assert res.status_code == 200
        a.refresh_from_db()
        assert a.published_at == before


class TestOrphanTags:
    def test_delete_article_removes_orphan_tags_only(self, staff_api, article_factory, tag_factory):
        solo, shared = tag_factory("Solo"), tag_factory("Shared")
        a = article_factory("A", tags=[solo, shared])
        article_factory("B", tags=[shared])
        assert staff_api.delete(f"/articles/{a.slug}").status_code == 204
        assert list(Tag.objects.values_list("name", flat=True)) == ["Shared"]

    def test_changing_tags_removes_orphans(self, staff_api):
        slug = new_article(staff_api, tags=["Velha", "Fica"]).json()["slug"]
        assert staff_api.patch(f"/articles/{slug}", {"tags": ["Fica", "Nova"]}).status_code == 200
        assert set(Tag.objects.values_list("name", flat=True)) == {"Fica", "Nova"}

    def test_unrelated_orphans_are_left_alone(self, staff_api, article_factory, tag_factory):
        tag_factory("Avulsa")
        a = article_factory("A")
        staff_api.delete(f"/articles/{a.slug}")
        assert Tag.objects.filter(name="Avulsa").exists()


def test_dashboard_scheduled_uses_same_logic(staff_api, article_factory):
    article_factory("Agendado", published_at=timezone.now() + timedelta(days=1))
    assert staff_api.get("/admin/summary").json()["articles"]["scheduled"] == 1
    assert Article.objects.count() == 1 and Testimonial.objects.count() == 0
