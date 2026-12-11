"""Autenticação JWT e formato de erros da API."""

import pytest

from conftest import STRONG_PASSWORD

pytestmark = pytest.mark.django_db


def test_token_pair_refresh_and_verify(api, reader):
    res = api.post("/token/pair", {"email": "reader@blog.com", "password": STRONG_PASSWORD})
    assert res.status_code == 200, res.content
    tokens = res.json()
    assert {"access", "refresh"} <= tokens.keys()

    refreshed = api.post("/token/refresh", {"refresh": tokens["refresh"]})
    assert refreshed.status_code == 200
    assert refreshed.json()["access"]

    assert api.post("/token/verify", {"token": tokens["access"]}).status_code == 200


def test_login_wrong_password(api, reader):
    assert api.post("/token/pair", {"email": "reader@blog.com", "password": "errada"}).status_code == 401


def test_login_inactive_user(api, user_factory):
    user_factory(email="off@blog.com", is_active=False)
    assert api.post("/token/pair", {"email": "off@blog.com", "password": STRONG_PASSWORD}).status_code == 401


@pytest.mark.parametrize(
    "header",
    ["Bearer invalido", "Bearer ", "Token abc", "abc"],
    ids=["bad-token", "empty-token", "wrong-scheme", "no-scheme"],
)
def test_protected_endpoint_rejects_bad_credentials(api, header):
    assert api.get("/me", HTTP_AUTHORIZATION=header).status_code == 401


def test_public_endpoint_with_invalid_token_is_401(api):
    """Token presente porém inválido não é ignorado silenciosamente."""
    assert api.get("/articles", HTTP_AUTHORIZATION="Bearer invalido").status_code == 401


def test_public_endpoint_with_wrong_scheme_is_treated_as_anonymous(api):
    assert api.get("/articles", HTTP_AUTHORIZATION="Basic abc").status_code == 200


def test_service_errors_use_detail_format(staff_api):
    res = staff_api.get("/articles/nao-existe")
    assert res.status_code == 404
    assert res.json() == {"detail": "article not found", "code": "article_not_found"}


def test_malformed_json_is_400(api):
    res = api.generic("POST", "/api/user", "{nao é json", content_type="application/json")
    assert res.status_code == 400


def test_openapi_docs_are_served(api):
    assert api.get("/docs").status_code == 200
    schema = api.get("/openapi.json").json()
    assert {"/api/articles", "/api/me", "/api/user", "/api/token/pair"} <= schema["paths"].keys()


def _pair(api):
    res = api.post("/token/pair", {"email": "reader@blog.com", "password": STRONG_PASSWORD})
    assert res.status_code == 200, res.content
    return res.json()


def test_refresh_lasts_seven_days(api, reader):
    from ninja_jwt.tokens import RefreshToken

    token = RefreshToken(_pair(api)["refresh"])
    assert token["exp"] - token["iat"] == 7 * 24 * 3600


def test_refresh_rotates_and_old_refresh_is_revoked(api, reader):
    old = _pair(api)["refresh"]
    res = api.post("/token/refresh", {"refresh": old})
    assert res.status_code == 200
    new = res.json()["refresh"]
    assert new and new != old
    # o refresh antigo foi para a blacklist: não renova de novo
    assert api.post("/token/refresh", {"refresh": old}).status_code == 401
    assert api.post("/token/refresh", {"refresh": new}).status_code == 200


def test_blacklist_revokes_refresh(api, reader):
    refresh = _pair(api)["refresh"]
    assert api.post("/token/blacklist", {"refresh": refresh}).status_code == 200
    assert api.post("/token/refresh", {"refresh": refresh}).status_code == 401


def test_login_updates_last_login(api, reader):
    _pair(api)
    reader.refresh_from_db()
    assert reader.last_login is not None
