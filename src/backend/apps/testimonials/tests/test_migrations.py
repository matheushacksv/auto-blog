import importlib

import pytest

from apps.testimonials import models

pytestmark = pytest.mark.django_db

migration = importlib.import_module("apps.testimonials.migrations.0003_backfill_slugs")
backfill = migration.backfill_slugs
Model = models.Testimonial


def blank_row(name, company=""):
    # slug vazio simula uma linha anterior à migration (no schema final só cabe uma por vez, pelo unique)
    return Model.objects.create(customer_name=name, company=company, slug="", quote="q")


def test_backfill_generates_slug_from_name_and_company_without_accents():
    row = blank_row("João", "Açaí SA")
    backfill(Model)
    row.refresh_from_db()
    assert row.slug == "joao-acai-sa"


def test_backfill_suffixes_on_collision_and_keeps_existing():
    Model.objects.create(customer_name="x", slug="maria", quote="q")
    row = blank_row("Maria")
    backfill(Model)
    row.refresh_from_db()
    assert row.slug == "maria-2"
    assert Model.objects.filter(slug="maria").count() == 1


def test_backfill_fallback_when_name_has_no_slug_chars():
    row = blank_row("***")
    backfill(Model)
    row.refresh_from_db()
    assert row.slug == "depoimento"


def test_forwards_uses_historical_model_from_registry():
    class FakeApps:
        def get_model(self, app, name):
            assert (app, name) == ("testimonials", "Testimonial")
            return Model

    row = blank_row("Ana")
    migration.forwards(FakeApps(), None)
    row.refresh_from_db()
    assert row.slug == "ana"
