from urllib.parse import urlparse

CACHE_CONTROL = "public, max-age=31536000, immutable"


def build_default_storage(
    *,
    bucket: str,
    endpoint_url: str,
    access_key: str,
    secret_key: str,
    public_url: str,
    region: str = "us-east-1",
) -> dict:
    """Storage S3-compatível (MinIO em dev; R2/S3 em produção, só trocando as variáveis).

    `endpoint_url` é o endereço interno (rede do compose); `public_url` é o que o navegador
    acessa. Por isso as URLs públicas são montadas por custom_domain e sem assinatura.
    """
    parsed = urlparse(public_url)
    options = {
        "bucket_name": bucket,
        "endpoint_url": endpoint_url or None,
        "access_key": access_key,
        "secret_key": secret_key,
        "region_name": region,
        "querystring_auth": False,
        "file_overwrite": False,
        # MinIO não resolve bucket por subdomínio; path-style funciona em MinIO, S3 e R2
        "addressing_style": "path",
        "signature_version": "s3v4",
        # nomes são uuid (únicos), então o objeto nunca muda: cache agressivo é seguro
        "object_parameters": {"CacheControl": CACHE_CONTROL},
    }
    if public_url:
        options["custom_domain"] = parsed.netloc + parsed.path.rstrip("/")
        options["url_protocol"] = f"{parsed.scheme}:"
    return {"BACKEND": "storages.backends.s3.S3Storage", "OPTIONS": options}


def build_default_storage_from_env(env: dict) -> dict:
    """Escolhe o storage padrão: S3 se `S3_BUCKET` estiver definido, senão o disco (MEDIA_ROOT)."""
    if not env.get("S3_BUCKET"):
        return {"BACKEND": "django.core.files.storage.FileSystemStorage"}
    return build_default_storage(
        bucket=env["S3_BUCKET"],
        endpoint_url=env.get("S3_ENDPOINT_URL", ""),
        access_key=env.get("S3_ACCESS_KEY", ""),
        secret_key=env.get("S3_SECRET_KEY", ""),
        public_url=env.get("S3_PUBLIC_URL", ""),
        region=env.get("S3_REGION") or "us-east-1",
    )
