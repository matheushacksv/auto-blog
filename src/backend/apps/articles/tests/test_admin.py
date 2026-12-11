import pytest
from django.contrib.admin.sites import AdminSite
from django.test import RequestFactory

from apps.articles.admin import ArticleAdmin
from apps.articles.models import Article

pytestmark = pytest.mark.django_db


def test_save_model_sets_author_and_reading_time(staff):
    request = RequestFactory().post("/")
    request.user = staff
    article = Article(title="t", slug="t", content="palavra " * 401)

    ArticleAdmin(Article, AdminSite()).save_model(request, article, form=None, change=False)

    article.refresh_from_db()
    assert article.author == staff
    assert article.reading_time == 3


def test_admin_changelist_renders(client, user_factory, article_factory):
    admin = user_factory(email="root@blog.com", is_staff=True, is_superuser=True)
    article_factory("visivel")
    client.force_login(admin)
    res = client.get("/admin/articles/article/")
    assert res.status_code == 200
    assert b"visivel" in res.content
