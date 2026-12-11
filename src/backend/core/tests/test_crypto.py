import pytest
from cryptography.fernet import Fernet

from core.crypto import DecryptionError, decrypt, encrypt


def test_roundtrip():
    token = encrypt("sk-ant-segredo")
    assert token != "sk-ant-segredo"
    assert "segredo" not in token
    assert decrypt(token) == "sk-ant-segredo"


def test_tokens_are_not_deterministic():
    assert encrypt("x") != encrypt("x")


def test_uses_dedicated_key_when_configured(settings):
    settings.CREDENTIALS_ENCRYPTION_KEY = Fernet.generate_key().decode()
    token = encrypt("abc")
    assert Fernet(settings.CREDENTIALS_ENCRYPTION_KEY).decrypt(token.encode()) == b"abc"


def test_derived_key_depends_on_secret_key(settings):
    settings.CREDENTIALS_ENCRYPTION_KEY = ""
    token = encrypt("abc")
    settings.SECRET_KEY = "outro-secret"
    with pytest.raises(DecryptionError):
        decrypt(token)


def test_key_rotation_without_migration_fails_loudly(settings):
    settings.CREDENTIALS_ENCRYPTION_KEY = Fernet.generate_key().decode()
    token = encrypt("abc")
    settings.CREDENTIALS_ENCRYPTION_KEY = Fernet.generate_key().decode()
    with pytest.raises(DecryptionError, match="encryption key changed"):
        decrypt(token)


def test_garbage_token():
    with pytest.raises(DecryptionError):
        decrypt("nao-e-um-token")
