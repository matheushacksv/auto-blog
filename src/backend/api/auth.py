from typing import Any

from django.contrib.auth.models import AnonymousUser
from django.http import HttpRequest
from ninja_jwt.authentication import JWTAuth
from ninja_jwt.exceptions import AuthenticationFailed, InvalidToken, TokenError
from ninja_jwt.schema import TokenObtainPairInputSchema, TokenRefreshInputSchema
from ninja_jwt.tokens import RefreshToken
from pydantic import field_validator


class SessionJWTAuth(JWTAuth):
    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        # Tokens issued before session versioning remain valid for unchanged accounts.
        if validated_token.get("session_version", 0) != user.session_version:
            raise AuthenticationFailed("User session was revoked")
        return user

    def authenticate(self, request, token):
        user = super().authenticate(request, token)
        permitted = request.path == "/api/me/password" or (request.path == "/api/me" and request.method == "GET")
        if user.must_change_password and not permitted:
            raise AuthenticationFailed("Password change required")
        return user


class SessionTokenPairInput(TokenObtainPairInputSchema):
    @classmethod
    def get_token(cls, user):
        refresh = RefreshToken.for_user(user)
        refresh["session_version"] = user.session_version
        return {"refresh": str(refresh), "access": str(refresh.access_token)}


class SessionTokenRefreshInput(TokenRefreshInputSchema):
    @field_validator("refresh")
    @classmethod
    def validate_session(cls, value):
        try:
            token = RefreshToken(value)
        except TokenError as exc:
            raise InvalidToken(str(exc)) from exc
        SessionJWTAuth().get_user(token)
        return value


class OptionalJWTAuth(SessionJWTAuth):
    """JWT opcional: sem token, segue como AnonymousUser; token inválido continua 401."""

    def __call__(self, request: HttpRequest) -> Any:
        user = super().__call__(request)
        if user:
            return user
        request.user = AnonymousUser()
        return request.user


optional_auth = OptionalJWTAuth()
