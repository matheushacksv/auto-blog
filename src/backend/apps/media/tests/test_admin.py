import pytest
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.articles.models import Article
from apps.media.models import MediaFile
from apps.testimonials import models as testimonial_models

pytestmark = pytest.mark.django_db


@pytest.fixture
def admin_client(client, user_factory):
    root = user_factory(email="root@blog.com", is_staff=True, is_superuser=True)
    client.force_login(root)
    return client


def test_media_add_uploads_through_service(admin_client, image_factory):
    res = admin_client.post("/admin/media/mediafile/add/", {"upload": image_factory("PNG", size=(30, 20))})
    assert res.status_code == 302
    media = MediaFile.objects.get()
    assert media.content_type == "image/webp" and media.file.name.endswith(".webp")
    assert default_storage.exists(media.file.name)
    assert media.uploaded_by.email == "root@blog.com"


def test_media_add_invalid_shows_error(admin_client):
    bad = SimpleUploadedFile("x.png", b"nope", content_type="image/png")
    res = admin_client.post("/admin/media/mediafile/add/", {"upload": bad})
    assert res.status_code == 200
    assert b"invalid image" in res.content
    assert MediaFile.objects.count() == 0


def test_media_changelist_change_and_delete(admin_client, user_factory, image_factory):
    from apps.media.services import upload_media_service

    media = upload_media_service(user_factory(email="s@blog.com", is_staff=True), image_factory("PNG"))
    assert admin_client.get("/admin/media/mediafile/add/").status_code == 200
    listing = admin_client.get("/admin/media/mediafile/")
    assert listing.status_code == 200 and media.url.encode() in listing.content
    detail = admin_client.get(f"/admin/media/mediafile/{media.pk}/change/")
    assert detail.status_code == 200 and media.url.encode() in detail.content

    name = media.file.name
    res = admin_client.post(f"/admin/media/mediafile/{media.pk}/delete/", {"post": "yes"})
    assert res.status_code == 302
    assert not default_storage.exists(name)


def test_media_bulk_delete_removes_objects(admin_client, user_factory, image_factory):
    from apps.media.services import upload_media_service

    staff = user_factory(email="s@blog.com", is_staff=True)
    names = []
    for _ in range(2):
        names.append(upload_media_service(staff, image_factory("PNG")).file.name)
    res = admin_client.post(
        "/admin/media/mediafile/",
        {"action": "delete_selected", "post": "yes", "_selected_action": list(MediaFile.objects.values_list("pk", flat=True))},
    )
    assert res.status_code == 302
    assert not any(default_storage.exists(n) for n in names)


def test_article_cover_upload_fills_url(admin_client, staff, category_factory, image_factory):
    category = category_factory("Geral")
    data = {
        "title": "Meu artigo", "slug": "meu-artigo", "content": "texto", "status": "draft", "origin": "human",
        "author": staff.pk, "category": category.pk, "excerpt": "", "meta_description": "", "cover_image_url": "",
        "cover_upload": image_factory("JPEG"),
    }
    res = admin_client.post("/admin/articles/article/add/", data)
    assert res.status_code == 302, res.content.decode()[:2000]
    article = Article.objects.get(slug="meu-artigo")
    media = MediaFile.objects.get()
    assert article.cover_image_url == media.url


def test_testimonial_uploads_fill_photo_and_cover(admin_client, image_factory):
    data = {
        "customer_name": "Ana", "slug": "ana", "quote": "Ótimo.", "status": "draft", "position": 0,
        "role": "", "company": "", "highlight": "", "highlight_label": "", "title": "", "content": "",
        "photo_url": "", "cover_image_url": "",
        "photo_upload": image_factory("PNG"), "cover_upload": image_factory("PNG"),
    }
    res = admin_client.post("/admin/testimonials/testimonial/add/", data)
    assert res.status_code == 302, res.content.decode()[:2000]
    t = testimonial_models.Testimonial.objects.get(slug="ana")
    urls = {m.url for m in MediaFile.objects.all()}
    assert {t.photo_url, t.cover_image_url} == urls and len(urls) == 2


def test_testimonial_keeps_manual_url_without_upload(admin_client):
    data = {
        "customer_name": "Bia", "slug": "bia", "quote": "Ok.", "status": "draft", "position": 0,
        "role": "", "company": "", "highlight": "", "highlight_label": "", "title": "", "content": "",
        "photo_url": "https://exemplo.com/a.png", "cover_image_url": "",
    }
    assert admin_client.post("/admin/testimonials/testimonial/add/", data).status_code == 302
    assert testimonial_models.Testimonial.objects.get(slug="bia").photo_url == "https://exemplo.com/a.png"
    assert not MediaFile.objects.exists()


def test_invalid_upload_in_article_form_is_rejected(admin_client, staff, category_factory):
    data = {"title": "X", "slug": "x", "content": "t", "status": "draft", "origin": "human", "author": staff.pk,
            "category": category_factory("G").pk, "cover_upload": SimpleUploadedFile("a.png", b"zzz")}
    res = admin_client.post("/admin/articles/article/add/", data)
    assert res.status_code == 200 and not Article.objects.exists()
