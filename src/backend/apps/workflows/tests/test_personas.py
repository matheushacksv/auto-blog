from unittest.mock import patch

import pytest

from apps.personas.models import Persona
from apps.workflows.services import create_run_service
from apps.workflows.worker import run_workflow_tick

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize("change", ["keep", "delete", "deactivate"])
def test_fixed_publication(staff, staff_api, workflow_factory, change):
    persona = Persona.objects.create(name="Ana", role="Editora")
    workflow = workflow_factory(("draft", "publish"), persona_mode="fixed", persona_id=persona.pk)
    run = create_run_service(staff, workflow.pk)
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.context["persona_id"] == persona.pk
    path = f"/workflow-runs/{run.pk}"
    assert staff_api.get(path).json()["persona"] == {
        "id": persona.pk, "name": "Ana", "slug": "ana", "role": "Editora", "avatar_url": None,
        "avatar_focus": {"x": 50, "y": 50, "zoom": 1},
    }
    if change == "delete":
        persona.delete()
        assert staff_api.get(path).json()["persona"] is None
    elif change == "deactivate":
        persona.is_active = False
        persona.save()
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.article.status == "published"
    assert run.article.persona_id == persona.pk
    assert run.article.versions.get().persona_id == persona.pk


@pytest.mark.parametrize("override", [False, True])
def test_random_selects_once(staff, workflow_factory, category_factory, override):
    category = category_factory()
    Persona.objects.create(name="Anyone")
    Persona.objects.create(name="Inactive", is_active=False).categories.add(category)
    other = category_factory()
    Persona.objects.create(name="Other").categories.add(other)
    eligible = Persona.objects.create(name="Ana")
    eligible.categories.add(category)
    if override:
        eligible.categories.add(other)
    workflow = workflow_factory(
        ("draft", "publish"), persona_mode="random", category_id=other.pk if override else category.pk,
        persona_category_id=category.pk if override else None,
    )
    run = create_run_service(staff, workflow.pk, topic="Blog")
    with patch("apps.workflows.services.random.choice", return_value=eligible.pk) as choice:
        assert run_workflow_tick() == 1
        assert run_workflow_tick() == 1
        choice.assert_called_once_with([eligible.pk])
    run.refresh_from_db()
    assert run.context["persona_id"] == run.article.persona_id == eligible.pk


@pytest.mark.parametrize("mode", ["random", "fixed"])
def test_no_eligible_persona(staff, workflow_factory, category_factory, caplog, mode):
    persona = Persona.objects.create(name="Ana")
    workflow = workflow_factory(
        ("draft",), persona_mode=mode, category_id=category_factory().pk,
        persona_id=persona.pk if mode == "fixed" else None,
    )
    run = create_run_service(staff, workflow.pk)
    if mode == "fixed":
        persona.is_active = False
        persona.save()
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.context["persona_id"] is None and run.article.persona is None
    assert "no eligible" in caplog.text


def test_refresh_keeps_persona(staff, workflow_factory, article_factory):
    original = Persona.objects.create(name="Ana")
    article = article_factory(persona=original)
    workflow = workflow_factory(
        ("draft", "publish"), mode="refresh", persona_mode="fixed", persona_id=Persona.objects.create(name="Bia").pk,
    )
    run = create_run_service(staff, workflow.pk, article_id=article.pk)
    assert run.context["persona_id"] == original.pk
    assert run_workflow_tick() == 1
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.article == article and run.article.persona == original
