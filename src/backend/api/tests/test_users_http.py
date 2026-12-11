import pytest

from apps.users.models import User
from conftest import STRONG_PASSWORD

pytestmark = pytest.mark.django_db


def signup(api, **kw):
    return api.post("/user", {"email": "Ana@Example.com", "password": STRONG_PASSWORD, "repeat_password": STRONG_PASSWORD, **kw})


class TestSignup:
    def test_is_public_and_returns_201(self, api):
        res = signup(api, name="  Ana ")
        assert res.status_code == 201, res.content
        body = res.json()
        assert body["email"] == "ana@example.com"
        assert body["name"] == "Ana"
        assert body["is_staff"] is False
        assert "password" not in body

    def test_cannot_escalate_to_staff(self, api):
        signup(api, is_staff=True, is_superuser=True)
        user = User.objects.get()
        assert not user.is_staff and not user.is_superuser

    def test_password_mismatch_is_422(self, api):
        res = api.post("/user", {"email": "a@b.com", "password": STRONG_PASSWORD, "repeat_password": "x"})
        assert res.status_code == 422

    def test_weak_password_is_422_with_messages(self, api):
        res = api.post("/user", {"email": "a@b.com", "password": "123", "repeat_password": "123"})
        assert res.status_code == 422
        assert isinstance(res.json()["detail"], list) and res.json()["detail"]
        assert not User.objects.exists()

    def test_duplicate_is_409(self, api):
        signup(api)
        res = signup(api)
        assert res.status_code == 409
        assert res.json() == {"detail": "user already exists", "code": "email_conflict", "field": "email"}

    def test_duplicate_ignores_email_case(self, api):
        signup(api)
        assert api.post("/user", {"email": "ANA@example.com", "password": STRONG_PASSWORD, "repeat_password": STRONG_PASSWORD}).status_code == 409

    def test_missing_fields_is_422(self, api):
        assert api.post("/user", {"email": "a@b.com"}).status_code == 422

    def test_signup_then_login(self, api):
        signup(api)
        assert api.post("/token/pair", {"email": "ana@example.com", "password": STRONG_PASSWORD}).status_code == 200


class TestMe:
    def test_requires_auth(self, api):
        assert api.get("/me").status_code == 401
        assert api.patch("/me", {"name": "x"}).status_code == 401

    def test_returns_current_user(self, reader_api, reader):
        body = reader_api.get("/me").json()
        assert body["id"] == reader.pk
        assert body["email"] == "reader@blog.com"

    def test_update_name(self, reader_api, reader):
        res = reader_api.patch("/me", {"name": "  Novo Nome "})
        assert res.status_code == 200
        assert res.json()["name"] == "Novo Nome"
        reader.refresh_from_db()
        assert reader.name == "Novo Nome"

    def test_update_requires_a_field(self, reader_api):
        assert reader_api.patch("/me", {}).status_code == 422

    def test_cannot_change_protected_fields(self, reader_api, reader):
        reader_api.patch("/me", {"name": "x", "is_staff": True, "email": "outro@blog.com"})
        reader.refresh_from_db()
        assert not reader.is_staff
        assert reader.email == "reader@blog.com"
