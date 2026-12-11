from datetime import timedelta

import pytest
from django.contrib.auth.models import AnonymousUser
from django.utils import timezone

from apps.testimonials import services
from apps.testimonials.models import Testimonial as Model
from core.exceptions import Conflict, InvalidData, NotAllowed, NotFound

pytestmark = pytest.mark.django_db

DATA = {"customer_name": "Ana", "quote": "ótimo"}


class TestList:
    def test_public_only_published_and_not_future(self, testimonial_factory):
        ok = testimonial_factory("ok")
        testimonial_factory("rascunho", published=False)
        testimonial_factory("futuro", published_at=timezone.now() + timedelta(days=1))
        assert list(services.list_testimonials_service(AnonymousUser())) == [ok]

    def test_reader_same_as_public(self, reader, testimonial_factory):
        ok = testimonial_factory("ok")
        testimonial_factory("rascunho", published=False)
        assert list(services.list_testimonials_service(reader)) == [ok]

    def test_staff_sees_all(self, staff, testimonial_factory):
        testimonial_factory("a")
        testimonial_factory("b", published=False)
        assert services.list_testimonials_service(staff).count() == 2


class TestGet:
    def test_visibility(self, staff, reader, testimonial_factory):
        ok = testimonial_factory("ok")
        draft = testimonial_factory("rascunho", published=False)
        future = testimonial_factory("futuro", published_at=timezone.now() + timedelta(days=1))
        assert services.get_testimonial_service(AnonymousUser(), ok.slug) == ok
        for hidden in (draft, future):
            for user in (AnonymousUser(), reader):
                with pytest.raises(NotFound):
                    services.get_testimonial_service(user, hidden.slug)
            assert services.get_testimonial_service(staff, hidden.slug) == hidden

    def test_unknown_slug(self):
        with pytest.raises(NotFound):
            services.get_testimonial_service(AnonymousUser(), "x")


class TestSlug:
    def test_generated_from_name_and_company_without_accents(self, staff):
        t = services.create_testimonial_service(staff, customer_name="João Açaí", company="Ação Ltda", quote="q")
        assert t.slug == "joao-acai-acao-ltda"

    def test_without_company(self, staff):
        assert services.create_testimonial_service(staff, **DATA).slug == "ana"

    def test_duplicates_get_suffix(self, staff):
        slugs = [services.create_testimonial_service(staff, **DATA).slug for _ in range(3)]
        assert slugs == ["ana", "ana-2", "ana-3"]

    def test_explicit_slug_used(self, staff):
        assert services.create_testimonial_service(staff, **DATA, slug="meu-case").slug == "meu-case"

    def test_explicit_slug_conflict(self, staff, testimonial_factory):
        testimonial_factory("a", slug="ocupado")
        with pytest.raises(Conflict):
            services.create_testimonial_service(staff, **DATA, slug="ocupado")
        assert Model.objects.count() == 1

    def test_update_slug_and_conflict(self, staff, testimonial_factory):
        a = testimonial_factory("a")
        b = testimonial_factory("b")
        with pytest.raises(Conflict):
            services.update_testimonial_service(staff, a.slug, slug=b.slug)
        # o próprio slug não conflita consigo mesmo
        assert services.update_testimonial_service(staff, a.slug, slug=a.slug).slug == a.slug
        assert services.update_testimonial_service(staff, a.slug, slug="novo").slug == "novo"

    def test_slug_is_stable_when_name_changes(self, staff, testimonial_factory):
        t = testimonial_factory("Ana")
        t = services.update_testimonial_service(staff, t.slug, customer_name="Beatriz")
        assert t.slug.startswith("ana")

    def test_update_with_slug_none_regenerates(self, staff, testimonial_factory):
        t = testimonial_factory("Ana", slug="velho")
        t = services.update_testimonial_service(staff, "velho", slug=None)
        assert t.slug == "ana"


class TestStory:
    def test_reading_time_computed_and_zero_without_content(self, staff):
        t = services.create_testimonial_service(staff, **DATA)
        assert t.reading_time == 0
        t = services.update_testimonial_service(staff, t.slug, content="## Início\n\n" + "palavra " * 450)
        assert t.reading_time == 3
        t = services.update_testimonial_service(staff, t.slug, content="")
        assert t.reading_time == 0

    def test_cover_set_and_cleared(self, staff):
        t = services.create_testimonial_service(staff, **DATA, cover_image_url="https://a.com/c.png")
        assert t.cover_image_url == "https://a.com/c.png"
        t = services.update_testimonial_service(staff, t.slug, cover_image_url=None)
        assert t.cover_image_url == ""


class TestCreate:
    def test_draft_has_no_published_at(self, staff):
        t = services.create_testimonial_service(staff, **DATA)
        assert t.status == "draft"
        assert t.published_at is None

    def test_published_sets_published_at(self, staff):
        t = services.create_testimonial_service(staff, **DATA, status="published")
        assert t.published_at is not None

    def test_photo_url_stored_as_string(self, staff):
        t = services.create_testimonial_service(staff, **DATA, photo_url="https://a.com/x.png")
        assert t.photo_url == "https://a.com/x.png"

    def test_highlight_label_requires_highlight(self, staff):
        with pytest.raises(InvalidData):
            services.create_testimonial_service(staff, **DATA, highlight_label="x")
        assert not Model.objects.exists()

    def test_permissions(self, reader):
        for user in (reader, AnonymousUser()):
            with pytest.raises(NotAllowed):
                services.create_testimonial_service(user, **DATA)


class TestUpdate:
    def test_publishing_sets_published_at_once(self, staff, testimonial_factory):
        t = testimonial_factory(published=False)
        t = services.update_testimonial_service(staff, t.slug, status="published")
        first = t.published_at
        assert first is not None
        t = services.update_testimonial_service(staff, t.slug, status="draft")
        t = services.update_testimonial_service(staff, t.slug, status="published")
        assert t.published_at == first

    def test_only_sent_fields_change(self, staff, testimonial_factory):
        t = testimonial_factory(role="CEO", position=3)
        t = services.update_testimonial_service(staff, t.slug, company="Acme")
        assert (t.role, t.position, t.company) == ("CEO", 3, "Acme")

    def test_photo_set_and_cleared(self, staff, testimonial_factory):
        t = testimonial_factory()
        t = services.update_testimonial_service(staff, t.slug, photo_url="https://a.com/x.png")
        assert t.photo_url == "https://a.com/x.png"
        t = services.update_testimonial_service(staff, t.slug, photo_url=None)
        assert t.photo_url == ""

    def test_final_state_highlight_rule(self, staff, testimonial_factory):
        t = testimonial_factory()
        with pytest.raises(InvalidData):
            services.update_testimonial_service(staff, t.slug, highlight_label="x")
        t = testimonial_factory(highlight="+1", highlight_label="x")
        with pytest.raises(InvalidData):
            services.update_testimonial_service(staff, t.slug, highlight="")

    def test_not_found_and_permissions(self, staff, reader, testimonial_factory):
        with pytest.raises(NotFound):
            services.update_testimonial_service(staff, "nao-existe", quote="x")
        t = testimonial_factory()
        with pytest.raises(NotAllowed):
            services.update_testimonial_service(reader, t.slug, quote="x")


class TestDelete:
    def test_delete(self, staff, testimonial_factory):
        t = testimonial_factory()
        services.delete_testimonial_service(staff, t.slug)
        assert not Model.objects.exists()

    def test_not_found_and_permissions(self, staff, reader, testimonial_factory):
        with pytest.raises(NotFound):
            services.delete_testimonial_service(staff, "nao-existe")
        t = testimonial_factory()
        with pytest.raises(NotAllowed):
            services.delete_testimonial_service(reader, t.slug)
        assert Model.objects.exists()
