import pytest

from conftest import embedding

pytestmark = pytest.mark.django_db


def test_embeddings_status_is_staff_only_and_reports_counts(
    staff_api,
    reader_api,
    credential_factory,
    staff,
    article_factory,
    testimonial_factory,
):
    credential_factory(staff, "openai")
    article_factory("Indexado", embedding=embedding(1, 0))
    article_factory("Pendente")
    article_factory("Rascunho", published=False)
    testimonial_factory("Case", embedding=embedding(1, 0))

    response = staff_api.get("/embeddings/status")
    assert response.status_code == 200
    assert response.json() == {
        "enabled": True,
        "articles_indexed": 1,
        "articles_total": 2,
        "cases_indexed": 1,
        "cases_total": 1,
    }
    assert reader_api.get("/embeddings/status").status_code == 403


def test_embeddings_status_disabled_without_credential(staff_api):
    response = staff_api.get("/embeddings/status")
    assert response.status_code == 200
    assert response.json() == {
        "enabled": False,
        "articles_indexed": 0,
        "articles_total": 0,
        "cases_indexed": 0,
        "cases_total": 0,
    }
