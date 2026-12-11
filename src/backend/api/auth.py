from typing import Any

from django.contrib.auth.models import AnonymousUser
from django.http import HttpRequest
from ninja_jwt.authentication import JWTAuth


class OptionalJWTAuth(JWTAuth):
    """JWT opcional: sem token, segue como AnonymousUser; token inválido continua 401."""

    def __call__(self, request: HttpRequest) -> Any:
        user = super().__call__(request)
        if user:
            return user
        request.user = AnonymousUser()
        return request.user


optional_auth = OptionalJWTAuth()
