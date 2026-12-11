from django.db.models import QuerySet

from apps.credentials.models import ProviderCredential
from core.crypto import DecryptionError, decrypt, encrypt
from core.exceptions import InvalidData, NotFound
from core.permissions import ensure_staff


def mask(api_key: str) -> str:
    return f"…{api_key[-4:]}"


def list_credentials_service(user) -> QuerySet[ProviderCredential]:
    ensure_staff(user)
    return ProviderCredential.objects.all()


def save_credential_service(user, provider: str, api_key: str) -> tuple[ProviderCredential, bool]:
    """Cria ou substitui a chave do provedor. Devolve (credencial, criada?)."""
    ensure_staff(user)
    credential, created = ProviderCredential.objects.update_or_create(
        provider=provider,
        defaults={"updated_by": user, "encrypted_key": encrypt(api_key), "key_hint": mask(api_key)},
    )
    return credential, created


def delete_credential_service(user, provider: str) -> None:
    ensure_staff(user)
    deleted, _ = ProviderCredential.objects.filter(provider=provider).delete()
    if not deleted:
        raise NotFound("credential not found", code="credential_not_found")


def has_credential(provider: str) -> bool:
    return ProviderCredential.objects.filter(provider=provider).exists()


def get_api_key(provider: str) -> str:
    """Uso interno (worker): devolve a chave em texto puro. Nunca exponha pela API."""
    credential = ProviderCredential.objects.filter(provider=provider).first()
    if credential is None:
        raise InvalidData(
            f"no API key configured for provider '{provider}'", code="credential_missing", field="provider"
        )
    try:
        return decrypt(credential.encrypted_key)
    except DecryptionError as exc:
        raise InvalidData(
            f"stored API key for '{provider}' cannot be read; save it again",
            code="credential_unreadable",
            field="provider",
        ) from exc
