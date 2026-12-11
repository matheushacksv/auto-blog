import pytest

from apps.users.models import User

pytestmark = pytest.mark.django_db


class TestUserManager:
    def test_create_user_normalizes_email_and_hashes_password(self):
        user = User.objects.create_user(email="  Ana@Example.COM ", password="segredo")
        assert user.email == "ana@example.com"
        assert user.password != "segredo"
        assert user.check_password("segredo")
        assert user.is_active and not user.is_staff and not user.is_superuser

    def test_create_user_requires_email(self):
        with pytest.raises(ValueError, match="E-mail is required"):
            User.objects.create_user(email="", password="x")

    def test_create_superuser_sets_flags(self):
        user = User.objects.create_superuser(email="root@blog.com", password="x")
        assert user.is_staff and user.is_superuser

    def test_email_is_username_field(self):
        assert User.USERNAME_FIELD == "email"
        assert User.REQUIRED_FIELDS == []

    def test_str(self):
        assert str(User(email="a@b.com")) == "a@b.com"
