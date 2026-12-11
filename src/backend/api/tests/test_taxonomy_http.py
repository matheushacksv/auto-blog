import pytest

pytestmark = pytest.mark.django_db


class TestCategories:
    def test_list_is_public(self, api, category_factory):
        category_factory("Python", description="desc")
        res = api.get("/categories")
        assert res.status_code == 200
        assert res.json() == [
            {"id": res.json()[0]["id"], "name": "Python", "slug": "python", "description": "desc", "article_count": 0}
        ]

    def test_article_count_public_vs_staff(self, api, staff_api, category_factory, article_factory):
        cat = category_factory("Python")
        article_factory("No ar", category=cat)
        article_factory("Rascunho", published=False, category=cat)
        assert api.get("/categories").json()[0]["article_count"] == 1
        assert staff_api.get("/categories").json()[0]["article_count"] == 2

    def test_invalid_token_is_401(self, api):
        assert api.get("/categories", headers={"Authorization": "Bearer x"}).status_code == 401

    def test_staff_creates(self, staff_api):
        res = staff_api.post("/categories", {"name": "  Machine  Learning "})
        assert res.status_code == 201, res.content
        assert res.json()["slug"] == "machine-learning"

    def test_duplicate_is_409(self, staff_api):
        staff_api.post("/categories", {"name": "Python"})
        assert staff_api.post("/categories", {"name": "python"}).status_code == 409

    def test_blank_name_is_422(self, staff_api):
        assert staff_api.post("/categories", {"name": "   "}).status_code == 422

    def test_reader_gets_403_and_anonymous_401(self, api, reader_api):
        assert reader_api.post("/categories", {"name": "x"}).status_code == 403
        assert api.post("/categories", {"name": "x"}).status_code == 401


class TestCategoryUpdateDelete:
    def test_patch_keeps_slug(self, staff_api, category_factory):
        category_factory("Python")
        res = staff_api.patch("/categories/python", {"name": "Python Avançado", "description": " nova "})
        assert res.status_code == 200, res.content
        assert res.json()["slug"] == "python" and res.json()["name"] == "Python Avançado"
        assert res.json()["description"] == "nova"

    def test_patch_explicit_slug(self, staff_api, category_factory):
        category_factory("Python")
        assert staff_api.patch("/categories/python", {"slug": "Py Thon"}).json()["slug"] == "py-thon"

    def test_patch_conflicts_are_409(self, staff_api, category_factory):
        category_factory("Python")
        category_factory("Django")
        assert staff_api.patch("/categories/python", {"slug": "django"}).status_code == 409
        assert staff_api.patch("/categories/python", {"name": "DJANGO"}).status_code == 409
        assert staff_api.patch("/categories/python", {"name": "PYTHON", "slug": "python"}).status_code == 200

    def test_patch_invalid_is_422(self, staff_api, category_factory):
        category_factory("Python")
        for body in ({}, {"name": "   "}, {"name": None}, {"slug": "!!!"}, {"slug": None}):
            assert staff_api.patch("/categories/python", body).status_code == 422, body

    def test_patch_unknown_is_404(self, staff_api):
        assert staff_api.patch("/categories/nope", {"name": "x"}).status_code == 404

    def test_delete_uncategorizes_articles_and_agents(self, staff_api, category_factory, article_factory, agent_factory):
        cat = category_factory("Python")
        article = article_factory("Post", category=cat)
        agent = agent_factory(category=cat)
        assert staff_api.delete("/categories/python").status_code == 204
        article.refresh_from_db()
        agent.refresh_from_db()
        assert article.category is None and agent.category is None
        assert staff_api.delete("/categories/python").status_code == 404

    def test_permissions(self, api, reader_api, category_factory):
        category_factory("Python")
        for client, code in ((api, 401), (reader_api, 403)):
            assert client.patch("/categories/python", {"name": "x"}).status_code == code
            assert client.delete("/categories/python").status_code == code


def test_tags_list_is_public(api, tag_factory):
    tag_factory("IA")
    tag_factory("Django")
    assert [t["name"] for t in api.get("/tags").json()] == ["Django", "IA"]
