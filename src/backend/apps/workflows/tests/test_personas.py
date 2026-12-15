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


def _waiting_run(staff, workflow_factory, **kwargs):
    workflow = workflow_factory(("draft", "approval", "publish"), **kwargs)
    run = create_run_service(staff, workflow.pk)
    assert run_workflow_tick() == 1
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.status == "waiting"
    return run


def _decide(api, run, **body):
    return api.post(f"/workflows/runs/{run.pk}/approval", {"action": "approve", **body}, content_type="application/json")


def _publish(staff, run):
    run.refresh_from_db()
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    return run.article


def test_approval_changes_persona(staff, staff_api, workflow_factory):
    ana = Persona.objects.create(name="Ana")
    bia = Persona.objects.create(name="Bia")
    run = _waiting_run(staff, workflow_factory, persona_mode="fixed", persona_id=ana.pk)
    response = _decide(staff_api, run, persona_id=bia.pk)
    assert response.status_code == 200, response.content
    assert response.json()["persona"]["id"] == bia.pk
    assert _publish(staff, run).persona_id == bia.pk


def test_approval_null_removes_persona(staff, staff_api, workflow_factory):
    ana = Persona.objects.create(name="Ana")
    run = _waiting_run(staff, workflow_factory, persona_mode="fixed", persona_id=ana.pk)
    assert _decide(staff_api, run, persona_id=None).status_code == 200
    assert _publish(staff, run).persona_id is None


def test_approval_absent_keeps_persona(staff, staff_api, workflow_factory):
    ana = Persona.objects.create(name="Ana")
    run = _waiting_run(staff, workflow_factory, persona_mode="fixed", persona_id=ana.pk)
    assert _decide(staff_api, run).status_code == 200
    assert _publish(staff, run).persona_id == ana.pk


def test_approval_invalid_persona(staff, staff_api, workflow_factory, category_factory):
    category = category_factory()
    other = category_factory()
    inactive = Persona.objects.create(name="Off", is_active=False)
    wrong = Persona.objects.create(name="Wrong")
    wrong.categories.add(other)
    run = _waiting_run(staff, workflow_factory, category_id=category.pk)
    for bad in (inactive.pk, wrong.pk, 999999):
        response = _decide(staff_api, run, persona_id=bad)
        assert response.status_code == 400, response.content
    run.refresh_from_db()
    assert run.status == "waiting"
    assert run.context.get("persona_id") is None


def test_changes_keeps_persona_choice(staff, staff_api, workflow_factory):
    bia = Persona.objects.create(name="Bia")
    run = _waiting_run(staff, workflow_factory)
    response = staff_api.post(
        f"/workflows/runs/{run.pk}/approval",
        {"action": "changes", "comment": "Ajuste", "persona_id": bia.pk}, content_type="application/json",
    )
    assert response.status_code == 200, response.content
    run.refresh_from_db()
    assert run.context["persona_id"] == bia.pk
