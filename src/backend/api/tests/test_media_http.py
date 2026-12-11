import pytest
from django.core.files.storage import default_storage

from apps.media.models import MediaFile
from apps.media.services import upload_media_service

pytestmark = pytest.mark.django_db

MULTIPART = "multipart/form-data; boundary=BoUnDaRyString"


def post_file(client, upload):
    from django.test.client import MULTIPART_CONTENT

    return client.post("/media", {"file": upload}, content_type=MULTIPART_CONTENT)


class TestUpload:
    def test_staff_uploads(self, staff_api, image_factory):
        res = post_file(staff_api, image_factory("PNG", size=(40, 30)))
        assert res.status_code == 201
        body = res.json()
        assert set(body) == {"id", "url", "width", "height", "size", "content_type", "original_name", "created_at"}
        assert body["content_type"] == "image/webp"
        assert (body["width"], body["height"]) == (40, 30)
        assert body["url"].endswith(MediaFile.objects.get(pk=body["id"]).file.name)

    def test_invalid_file_is_422(self, staff_api):
        from django.core.files.uploadedfile import SimpleUploadedFile

        res = post_file(staff_api, SimpleUploadedFile("x.png", b"texto", content_type="image/png"))
        assert res.status_code == 422

    def test_missing_file_is_422(self, staff_api):
        assert staff_api.post("/media", {}).status_code == 422

    def test_permissions(self, api, reader_api, image_factory):
        assert post_file(api, image_factory("PNG")).status_code == 401
        assert post_file(reader_api, image_factory("PNG")).status_code == 403
        assert MediaFile.objects.count() == 0


class TestList:
    def test_staff_lists_paginated_newest_first(self, staff_api, staff, image_factory):
        a = upload_media_service(staff, image_factory("PNG"))
        b = upload_media_service(staff, image_factory("PNG"))
        body = staff_api.get("/media").json()
        assert body["count"] == 2
        assert [i["id"] for i in body["items"]] == [b.pk, a.pk]

    def test_permissions(self, api, reader_api):
        assert api.get("/media").status_code == 401
        assert reader_api.get("/media").status_code == 403


class TestDelete:
    def test_staff_deletes(self, staff_api, staff, image_factory):
        media = upload_media_service(staff, image_factory("PNG"))
        name = media.file.name
        assert staff_api.delete(f"/media/{media.pk}").status_code == 204
        assert not default_storage.exists(name)
        assert not MediaFile.objects.exists()

    def test_missing_is_404(self, staff_api):
        assert staff_api.delete("/media/999").status_code == 404

    def test_permissions(self, api, reader_api, staff, image_factory):
        media = upload_media_service(staff, image_factory("PNG"))
        assert api.delete(f"/media/{media.pk}").status_code == 401
        assert reader_api.delete(f"/media/{media.pk}").status_code == 403
        assert MediaFile.objects.count() == 1
