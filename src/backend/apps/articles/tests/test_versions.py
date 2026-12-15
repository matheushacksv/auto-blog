from importlib import import_module

import pytest
from django.apps import apps
from django.db import connection

from apps.articles.services import create_article_service, update_article_service
from apps.articles.versions import record_version

pytestmark = pytest.mark.django_db


def test_retention_and_no_duplicates(staff):
    article = create_article_service(staff, title="Post", content="Texto", tags=["Django", "Python"])
    update_article_service(staff, article.slug, tags=["Python", "Django"])
    assert article.versions.count() == 1
    for n in range(51):
        update_article_service(staff, article.slug, content=f"Texto {n}")
    assert list(article.versions.values_list("number", flat=True)) == list(range(52, 2, -1))


def test_backfill(article_factory, tag_factory):
    human = article_factory(tags=[tag_factory("Django")], cover_image_url="https://example.com/capa.png")
    ai = article_factory(origin="ai")
    migration = import_module("apps.articles.migrations.0006_articleversion")
    migration.backfill(apps, connection.schema_editor())
    initial = human.versions.get()
    assert (initial.number, initial.source, initial.note) == (1, "human", "Versão inicial")
    assert initial.tags == ["Django"] and initial.cover_url == human.cover_image_url
    assert ai.versions.get().source == "ai_job"
    assert record_version(human, "human") is None
