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


class TestAdministrators:
    path = "/admin/administrators"
    payload = {
        "name": "  Editora  ",
        "email": "EDITORA@example.com",
        "password": STRONG_PASSWORD,
        "repeat_password": STRONG_PASSWORD,
    }

    def test_first_login_and_one_use_reset_link(self, api, api_as, user_factory):
        manager = api_as(user_factory(is_staff=True, is_superuser=True))
        created = manager.post(self.path, self.payload).json()
        login = {"email": created["email"], "password": STRONG_PASSWORD}
        tokens = api.post("/token/pair", login).json()
        auth = {"HTTP_AUTHORIZATION": f"Bearer {tokens['access']}"}
        assert api.get("/me", **auth).json()["must_change_password"] is True
        assert api.get("/admin/summary", **auth).status_code == 401
        new_password = "Changed-Password-987!"
        assert api.post("/me/password", {"password": new_password, "repeat_password": new_password}, **auth).status_code == 204
        assert api.get("/me", **auth).status_code == 401
        new_tokens = api.post("/token/pair", {"email": created["email"], "password": new_password}).json()
        assert api.get("/me", HTTP_AUTHORIZATION=f"Bearer {new_tokens['access']}").json()["must_change_password"] is False
        link = manager.post(f"{self.path}/{created['id']}/reset-link", {}).json()
        reset = {**link, "password": "Another-Password-789!", "repeat_password": "Another-Password-789!"}
        assert api.post("/password-reset", reset).status_code == 204
        assert api.post("/password-reset", reset).status_code == 422
        assert api.get("/me", HTTP_AUTHORIZATION=f"Bearer {new_tokens['access']}").status_code == 401

    def test_demote_revokes_session_and_self_demotion_is_blocked(self, api, api_as, user_factory):
        manager = user_factory(is_staff=True, is_superuser=True)
        other = user_factory(is_staff=True, is_superuser=True)
        client = api_as(manager)
        tokens = api.post("/token/pair", {"email": other.email, "password": STRONG_PASSWORD}).json()
        assert client.patch(f"{self.path}/{manager.pk}", {"action": "demote"}).status_code == 409
        response = client.patch(f"{self.path}/{other.pk}", {"action": "demote"})
        assert response.status_code == 200 and response.json()["is_superuser"] is False
        assert api.get("/me", HTTP_AUTHORIZATION=f"Bearer {tokens['access']}").status_code == 401
        assert api.post("/token/refresh", {"refresh": tokens["refresh"]}).status_code == 401

    def test_requires_superuser_for_list_and_create(self, api, staff_api, reader_api):
        for client, status in ((api, 401), (staff_api, 403), (reader_api, 403)):
            assert client.get(self.path).status_code == status
            assert client.post(self.path, self.payload).status_code == status
        assert not User.objects.filter(email="editora@example.com").exists()

    def test_create_and_list_staff_without_granting_superuser(self, api, api_as, user_factory, reader):
        manager = user_factory(is_staff=True, is_superuser=True)
        inactive = user_factory(is_staff=True, is_active=False)
        client = api_as(manager)
        res = client.post(self.path, {**self.payload, "is_superuser": True})
        assert res.status_code == 201, res.content
        created = res.json()
        assert created["name"] == "Editora"
        assert created["email"] == "editora@example.com"
        assert created["is_staff"] is True and created["is_superuser"] is False
        assert "password" not in created
        assert api.post("/token/pair", {"email": created["email"], "password": STRONG_PASSWORD}).status_code == 200
        listed = {row["id"]: row for row in client.get(self.path).json()}
        assert set(listed) == {manager.pk, inactive.pk, created["id"]}
        assert listed[inactive.pk]["is_active"] is False
        assert client.get("/me").json()["is_superuser"] is True

    def test_rejects_weak_and_duplicate_without_promoting_existing_user(self, api_as, user_factory, reader):
        client = api_as(user_factory(is_staff=True, is_superuser=True))
        weak = client.post(self.path, {**self.payload, "password": "123", "repeat_password": "123"})
        assert weak.status_code == 422
        assert weak.json()["code"] == "password_invalid"
        duplicate = client.post(self.path, {**self.payload, "email": reader.email.upper()})
        assert duplicate.status_code == 409
        assert duplicate.json()["code"] == "email_conflict"
        reader.refresh_from_db()
        assert reader.is_staff is False

    def test_deactivate_and_reactivate_require_a_new_login(self, api, api_as, user_factory):
        manager = api_as(user_factory(is_staff=True, is_superuser=True))
        account = user_factory(is_staff=True)
        login = {"email": account.email, "password": STRONG_PASSWORD}
        tokens = api.post("/token/pair", login).json()
        old_access = {"HTTP_AUTHORIZATION": f"Bearer {tokens['access']}"}
        # A rotated refresh token must be revoked too.
        refresh = api.post("/token/refresh", {"refresh": tokens["refresh"]}).json()["refresh"]
        path = f"{self.path}/{account.pk}"

        response = manager.patch(path, {"action": "deactivate"})
        assert response.status_code == 200, response.content
        assert response.json()["is_active"] is False
        assert response.json()["deactivate_at"]
        assert api.get("/me", **old_access).status_code == 401
        assert api.post("/token/refresh", {"refresh": refresh}).status_code == 401
        assert api.post("/token/pair", login).status_code == 401

        response = manager.patch(path, {"action": "reactivate"})
        assert response.status_code == 200, response.content
        assert response.json()["is_active"] is True and response.json()["deactivate_at"] is None
        assert api.get("/me", **old_access).status_code == 401
        assert api.post("/token/refresh", {"refresh": refresh}).status_code == 401
        new_tokens = api.post("/token/pair", login).json()
        assert api.get("/me", HTTP_AUTHORIZATION=f"Bearer {new_tokens['access']}").status_code == 200
        assert api.post("/token/refresh", {"refresh": new_tokens["refresh"]}).status_code == 200

    def test_promotion_requires_superuser_and_takes_effect_on_new_login(self, api, api_as, user_factory, staff_api, reader):
        manager_user = user_factory(is_staff=True, is_superuser=True)
        manager = api_as(manager_user)
        account = user_factory(is_staff=True)
        inactive = user_factory(is_staff=True, is_active=False)
        login = {"email": account.email, "password": STRONG_PASSWORD}
        old = api.post("/token/pair", login).json()
        path = f"{self.path}/{account.pk}"

        assert staff_api.patch(path, {"action": "promote"}).status_code == 403
        assert manager.patch(f"{self.path}/{reader.pk}", {"action": "promote"}).status_code == 404
        assert manager.patch(f"{self.path}/{inactive.pk}", {"action": "promote"}).status_code == 409
        assert manager.patch(f"{self.path}/{manager_user.pk}", {"action": "deactivate"}).status_code == 409
        assert manager.patch(path, {"action": "remove-superuser"}).status_code == 422

        res = manager.patch(path, {"action": "promote"})
        assert res.status_code == 200 and res.json()["is_superuser"] is True
        assert api.get(self.path, HTTP_AUTHORIZATION=f"Bearer {old['access']}").status_code == 401
        assert api.post("/token/refresh", {"refresh": old["refresh"]}).status_code == 401
        new = api.post("/token/pair", login).json()
        assert api.get(self.path, HTTP_AUTHORIZATION=f"Bearer {new['access']}").status_code == 200
