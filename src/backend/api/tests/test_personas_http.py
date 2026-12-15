from datetime import timedelta

import pytest
from django.utils import timezone

from apps.personas.models import Persona

pytestmark = pytest.mark.django_db


def test_persona_crud(staff_api, category_factory, article_factory, workflow_factory):
    category = category_factory("Python")
    data = {"name": "Ana Sá", "category_ids": [category.pk], "avatar_url": "https://example.org/a.png"}
    response = staff_api.post("/personas", data)
    assert response.status_code == 201, response.content
    persona = response.json()
    assert persona["slug"] == "ana-sa" and persona["is_active"]
    assert persona["avatar_url"] == data["avatar_url"]
    assert persona["categories"] == [{"id": category.pk, "name": "Python", "slug": "python"}]
    assert staff_api.post("/personas", data).status_code == 409
    path = f"/personas/{persona['id']}"
    assert staff_api.get(path).json() == persona
    assert staff_api.patch(path, {"category_ids": [0]}).status_code == 422
    changed = staff_api.patch(path, {"category_ids": [], "slug": "ana", "avatar_url": None}).json()
    assert changed["categories"] == [] and changed["avatar_url"] is None and changed["slug"] == "ana"
    article = article_factory(persona_id=persona["id"], published=False)
    workflow = workflow_factory(persona_mode="fixed", persona_id=persona["id"])
    assert staff_api.get("/personas").json()[0]["article_count"] == 1
    assert staff_api.delete(path).status_code == 204
    assert staff_api.get(path).status_code == 404
    article.refresh_from_db()
    workflow.refresh_from_db()
    assert article.persona_id is None and workflow.persona_id is None


def test_avatar_focus_defaults_round_trip_and_validation(staff_api):
    persona = staff_api.post("/personas", {"name": "Ana"}).json()
    assert persona["avatar_focus"] == {"x": 50, "y": 50, "zoom": 1}
    path = f"/personas/{persona['id']}"
    focus = {"x": 12.5, "y": 80, "zoom": 2.5}
    assert staff_api.patch(path, {"avatar_focus": focus}).json()["avatar_focus"] == focus
    assert staff_api.get(path).json()["avatar_focus"] == focus
    assert staff_api.patch(path, {"name": "Bia"}).json()["avatar_focus"] == focus
    saved = Persona.objects.get(pk=persona["id"])
    assert (saved.avatar_x, saved.avatar_y, saved.avatar_zoom) == (12.5, 80, 2.5)
    created = staff_api.post("/personas", {"name": "Caio", "avatar_focus": focus}).json()
    assert created["avatar_focus"] == focus
    for bad in [{"x": -1}, {"x": 101}, {"y": 100.1}, {"zoom": 0.9}, {"zoom": 3.1}, None]:
        assert staff_api.patch(path, {"avatar_focus": bad}).status_code == 422
    assert staff_api.get(path).json()["avatar_focus"] == focus


def test_persona_permissions(api, reader_api):
    for client, status in [(api, 401), (reader_api, 403)]:
        assert client.get("/personas").status_code == status
        assert client.post("/personas", {"name": "Ana"}).status_code == status
        assert client.get("/personas/1").status_code == status
        assert client.patch("/personas/1", {"name": "Ana"}).status_code == status
        assert client.delete("/personas/1").status_code == status


@pytest.mark.parametrize("data", [
    {"name": " "}, {"name": "a" * 81}, {"role": "a" * 101}, {"bio": "a" * 801},
    {"category_ids": [0]}, {"avatar_url": "bad"}, {"linkedin_url": "bad"},
])
def test_persona_validation(staff_api, data):
    assert staff_api.post("/personas", {"name": "Ana", **data}).status_code == 422
    assert not Persona.objects.exists()


def test_final_category_and_version_restore(staff_api, category_factory):
    category = category_factory()
    persona = Persona.objects.create(name="Ana")
    persona.categories.add(category)
    data = {"title": "Texto", "content": "Teste", "persona_id": persona.pk}
    assert staff_api.post("/articles", data).status_code == 400
    saved = staff_api.post("/articles", {**data, "category_id": category.pk}).json()
    assert saved["persona"] == {"id": persona.pk, "name": "Ana", "slug": "ana", "avatar_url": None,
                               "avatar_focus": {"x": 50, "y": 50, "zoom": 1}}
    path = "/articles/texto"
    assert staff_api.patch(path, {"category_id": category_factory().pk}).status_code == 400
    assert staff_api.patch(path, {"category_id": None}).status_code == 400
    assert staff_api.patch(path, {"persona_id": None}).json()["persona"] is None
    assert staff_api.get(path + "/versions/1").json()["persona_id"] == persona.pk
    assert staff_api.post(path + "/versions/1/restore").json()["persona"] == saved["persona"]
    assert staff_api.patch(path, {"persona_id": None, "category_id": None}).status_code == 200
    persona.is_active = False
    persona.save()
    assert staff_api.patch(path, {"persona_id": persona.pk, "category_id": category.pk}).status_code == 400


def test_public_authors(api, staff_api, article_factory, staff):
    ana = Persona.objects.create(name="Ana", role="Editora", bio="Bio", avatar_url="https://example.org/a.png",
                                 avatar_x=20.5, avatar_y=30, avatar_zoom=2)
    article = article_factory(persona=ana)
    article_factory(persona=ana, published=False)
    article_factory(persona=ana, published_at=timezone.now() + timedelta(days=1))
    article_factory(persona=Persona.objects.create(name="Bia"), published=False)
    article_factory(persona=Persona.objects.create(name="Carol"), published_at=timezone.now() + timedelta(days=1))
    unsigned = article_factory()
    author = {
        "id": ana.pk, "name": "Ana", "slug": "ana", "role": "Editora", "bio": "Bio", "avatar_url": ana.avatar_url,
        "avatar_focus": {"x": 20.5, "y": 30, "zoom": 2},
    }
    assert api.get("/authors/ana").json() == {**author, "linkedin_url": None}
    authors = api.get("/authors").json()
    assert len(authors) == 1 and authors[0]["slug"] == "ana" and authors[0]["updated_at"]
    for client in (api, staff_api):
        page = client.get("/articles", {"author": "ana"}).json()
        assert page["count"] == 1
        assert page["items"][0]["author"] == {**author, "kind": "persona"}
    assert api.get(f"/articles/{article.slug}").json()["author"] == {**author, "kind": "persona"}
    user = {"id": staff.pk, "name": staff.name, "kind": "user", "slug": None, "role": "", "bio": "", "avatar_url": None,
            "avatar_focus": None}
    assert api.get(f"/articles/{unsigned.slug}").json()["author"] == user
    ana.is_active = False
    ana.save()
    assert api.get("/authors/ana").status_code == 404
    assert api.get("/authors").json() == []
    ana.delete()
    assert api.get(f"/articles/{article.slug}").json()["author"] == user


def test_workflow_settings(staff_api, category_factory, agent_factory):
    category = category_factory()
    persona = Persona.objects.create(name="Ana")
    persona.categories.add(category)
    data = {
        "name": "Blog", "persona_mode": "fixed",
        "steps": [{"key": "draft", "name": "Draft", "kind": "draft", "agent_id": agent_factory().pk}],
    }
    assert staff_api.post("/workflows", data).status_code == 400
    data["persona_id"] = persona.pk
    assert staff_api.post("/workflows", data).status_code == 400
    saved = staff_api.post("/workflows", {**data, "category_id": category.pk}).json()
    assert saved["persona"]["id"] == saved["persona_id"] == persona.pk
    path = f"/workflows/{saved['id']}"
    assert staff_api.patch(path, {"category_id": None}).status_code == 400
    random_mode = {"persona_mode": "random", "category_id": None}
    assert staff_api.patch(path, random_mode).status_code == 422
    changed = staff_api.patch(path, {**random_mode, "persona_category_id": category.pk}).json()
    assert changed["persona_mode"] == "random" and changed["persona"] is None
    assert changed["persona_category"]["id"] == changed["persona_category_id"] == category.pk
