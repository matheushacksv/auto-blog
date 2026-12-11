from core.storage import CACHE_CONTROL, build_default_storage_from_env

ENV = {
    "S3_BUCKET": "media",
    "S3_ENDPOINT_URL": "http://minio:9000",
    "S3_ACCESS_KEY": "ak",
    "S3_SECRET_KEY": "sk",
    "S3_PUBLIC_URL": "http://localhost:9000/media/",
    "S3_REGION": "",
}


def test_without_bucket_uses_filesystem():
    assert build_default_storage_from_env({"S3_BUCKET": ""}) == {
        "BACKEND": "django.core.files.storage.FileSystemStorage"
    }
    assert build_default_storage_from_env({})["BACKEND"].endswith("FileSystemStorage")


def test_with_bucket_uses_s3():
    storage = build_default_storage_from_env(ENV)
    opts = storage["OPTIONS"]
    assert storage["BACKEND"] == "storages.backends.s3.S3Storage"
    assert opts["bucket_name"] == "media"
    assert opts["endpoint_url"] == "http://minio:9000"
    assert opts["region_name"] == "us-east-1"  # padrão quando vazio
    assert opts["querystring_auth"] is False
    assert opts["file_overwrite"] is False
    assert opts["custom_domain"] == "localhost:9000/media"
    assert opts["url_protocol"] == "http:"
    assert opts["object_parameters"] == {"CacheControl": CACHE_CONTROL}


def test_s3_without_public_url_or_endpoint_falls_back_to_defaults():
    opts = build_default_storage_from_env({"S3_BUCKET": "b"})["OPTIONS"]
    assert "custom_domain" not in opts
    assert opts["endpoint_url"] is None


def test_public_url_is_built_without_signature():
    from storages.backends.s3 import S3Storage

    cfg = build_default_storage_from_env(ENV)["OPTIONS"]
    storage = S3Storage(**cfg)
    assert storage.url("uploads/2026/12/x.webp") == "http://localhost:9000/media/uploads/2026/12/x.webp"
