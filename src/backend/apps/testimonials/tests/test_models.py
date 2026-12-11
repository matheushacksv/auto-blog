from datetime import timedelta

import pytest
from django.utils import timezone

from apps.testimonials import models

pytestmark = pytest.mark.django_db


def test_defaults(testimonial_factory):
    t = models.Testimonial.objects.create(customer_name="Ana", slug="ana", quote="ótimo")
    assert t.status == models.Testimonial.Status.DRAFT
    assert t.position == 0
    assert t.published_at is None
    assert t.photo_url == t.role == t.company == t.highlight == t.highlight_label == ""
    assert t.title == t.content == t.cover_image_url == ""
    assert t.reading_time == 0
    assert t.created_at and t.updated_at


def test_str_with_and_without_company():
    assert str(models.Testimonial(customer_name="Ana", company="Acme")) == "Ana — Acme"
    assert str(models.Testimonial(customer_name="Ana")) == "Ana"


def test_ordering_position_then_recent_published_then_id(testimonial_factory):
    now = timezone.now()
    last = testimonial_factory("ultimo", position=5)
    old = testimonial_factory("antigo", position=1, published_at=now - timedelta(days=2))
    new = testimonial_factory("novo", position=1, published_at=now - timedelta(days=1))
    assert list(models.Testimonial.objects.all()) == [new, old, last]


def test_slug_is_unique(testimonial_factory):
    from django.db import IntegrityError, transaction

    testimonial_factory("Ana", slug="ana")
    with pytest.raises(IntegrityError), transaction.atomic():
        models.Testimonial.objects.create(customer_name="Outra", slug="ana", quote="q")
