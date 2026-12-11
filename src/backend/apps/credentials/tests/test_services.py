import pytest

from apps.credentials import services
from apps.credentials.models import ProviderCredential
from core.exceptions import InvalidData, NotAllowed, NotFound

pytestmark = pytest.mark.django_db
KEY = "sk-ant-api03-" + "a" * 36 + "WXYZ"


def test_save_encrypts_and_masks(staff):
    credential, created = services.save_credential_service(staff, "anthropic", KEY)
    assert created
    assert credential.key_hint == "…WXYZ"
    stored = ProviderCredential.objects.get()
    assert KEY not in stored.encrypted_key
    assert services.get_api_key("anthropic") == KEY


def test_save_replaces_existing(staff):
    services.save_credential_service(staff, "anthropic", KEY)
    new_key = "sk-ant-api03-" + "b" * 36 + "NOVA"
    credential, created = services.save_credential_service(staff, "anthropic", new_key)
    assert not created
    assert ProviderCredential.objects.count() == 1
    assert services.get_api_key("anthropic") == new_key and credential.key_hint == "…NOVA"


def test_one_credential_per_provider(staff):
    services.save_credential_service(staff, "anthropic", KEY)
    services.save_credential_service(staff, "openai", "sk-proj-" + "c" * 40)
    assert [c.provider for c in services.list_credentials_service(staff)] == ["anthropic", "openai"]


def test_staff_share_credentials(staff, user_factory):
    other = user_factory(is_staff=True)
    credential, _ = services.save_credential_service(staff, "anthropic", KEY)
    assert list(services.list_credentials_service(other)) == [credential]
    assert services.has_credential("anthropic")
    updated, created = services.save_credential_service(other, "anthropic", KEY)
    assert not created and updated.pk == credential.pk and updated.updated_by == other
    assert services.get_api_key("anthropic") == KEY


def test_requires_staff(reader):
    with pytest.raises(NotAllowed):
        services.save_credential_service(reader, "anthropic", KEY)
    with pytest.raises(NotAllowed):
        services.list_credentials_service(reader)


def test_delete(staff):
    services.save_credential_service(staff, "anthropic", KEY)
    services.delete_credential_service(staff, "anthropic")
    assert not services.has_credential("anthropic")
    with pytest.raises(NotFound):
        services.delete_credential_service(staff, "anthropic")


def test_unreadable_key_asks_to_save_again(staff, settings):
    services.save_credential_service(staff, "anthropic", KEY)
    settings.SECRET_KEY = "secret-trocado"
    with pytest.raises(InvalidData, match="save it again"):
        services.get_api_key("anthropic")


def test_str(staff):
    credential, _ = services.save_credential_service(staff, "anthropic", KEY)
    assert str(credential) == "anthropic (…WXYZ)"
    assert KEY not in str(credential)
