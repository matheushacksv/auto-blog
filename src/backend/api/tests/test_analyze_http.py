import pytest

from apps.articles.models import Article

pytestmark = pytest.mark.django_db

BODY = {
    "title": "Como configurar o Django para produção com segurança",
    "excerpt": "Resumo.",
    "meta_description": "Meta",
    "content": (
        "Configurar o Django para produção exige cuidado.\n\n## Django em produção\n\n"
        "Veja [um](/artigos/publicado), [dois](/artigos/rascunho) e [fonte](https://docs.djangoproject.com/).\n"
    ),
    "tags": ["django"],
}


def test_requires_staff(api, reader_api):
    assert api.post("/articles/analyze", BODY).status_code == 401
    assert reader_api.post("/articles/analyze", BODY).status_code == 403


def test_analyze_shape_and_no_writes(staff_api, article_factory):
    article_factory("Publicado", slug="publicado")
    article_factory("Rascunho", slug="rascunho", published=False)
    before = Article.objects.count()
    response = staff_api.post("/articles/analyze", BODY)
    assert response.status_code == 200, response.content
    data = response.json()
    assert set(data) == {
        "score", "word_count", "reading_minutes", "checks", "slop", "focus_keyword", "faq", "links",
    }
    assert set(data["checks"][0]) == {"key", "label", "status", "detail", "weight"}
    assert data["links"] == {"internal": 2, "external": 1, "broken_internal": ["/artigos/rascunho"]}
    assert data["focus_keyword"] and 0 <= data["score"] <= 100
    assert Article.objects.count() == before


def test_analyze_accepts_empty_fields_and_limits(staff_api):
    assert staff_api.post("/articles/analyze", {}).status_code == 200
    assert staff_api.post("/articles/analyze", {"title": "a" * 201}).status_code == 422
    assert staff_api.post("/articles/analyze", {"meta_description": "a" * 161}).status_code == 422
    assert staff_api.post("/articles/analyze", {"excerpt": "a" * 301}).status_code == 422
    assert staff_api.post("/articles/analyze", {"tags": [f"t{i}" for i in range(11)]}).status_code == 422


def test_self_link_ignored_with_slug(staff_api):
    body = {**BODY, "slug": "Rascunho", "content": BODY["content"]}
    data = staff_api.post("/articles/analyze", body).json()
    assert "/artigos/rascunho" not in data["links"]["broken_internal"]


def test_analyze_query_count(staff_api, django_assert_max_num_queries):
    with django_assert_max_num_queries(4):
        assert staff_api.post("/articles/analyze", BODY).status_code == 200
