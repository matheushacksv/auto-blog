"""Criptografia simétrica (Fernet) para segredos guardados no banco, como as API keys dos usuários."""

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings


class DecryptionError(Exception):
    pass


def _fernet() -> Fernet:
    key = settings.CREDENTIALS_ENCRYPTION_KEY
    if not key:
        # Sem chave dedicada, deriva uma do SECRET_KEY. Em produção, defina CREDENTIALS_ENCRYPTION_KEY:
        # trocar o SECRET_KEY invalidaria todas as credenciais salvas.
        key = base64.urlsafe_b64encode(hashlib.sha256(settings.SECRET_KEY.encode()).digest()).decode()
    return Fernet(key)


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as exc:
        raise DecryptionError("could not decrypt value (encryption key changed?)") from exc
