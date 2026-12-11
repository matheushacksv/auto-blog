import pytest
from django.core.exceptions import ValidationError as DjangoValidationError

from apps.users.models import User
from apps.users.services import create_user_service, update_user_service
from core.exceptions import Conflict

pytestmark = pytest.mark.django_db
PWD = "S3nh@-Forte-123"


class TestCreateUserService:
    def test_creates_user(self):
        user = create_user_service(email="ana@blog.com", password=PWD, name="Ana")
        assert User.objects.get(pk=user.pk).name == "Ana"
        assert user.check_password(PWD)

    @pytest.mark.parametrize("password", ["123", "password", "12345678901"])
    def test_rejects_weak_passwords(self, password):
        with pytest.raises(DjangoValidationError):
            create_user_service(email="ana@blog.com", password=password)
        assert not User.objects.exists()

    def test_rejects_password_similar_to_email(self):
        with pytest.raises(DjangoValidationError):
            create_user_service(email="anabeatriz@blog.com", password="anabeatriz")

    def test_duplicate_email_raises_conflict(self):
        create_user_service(email="ana@blog.com", password=PWD)
        with pytest.raises(Conflict, match="user already exists"):
            create_user_service(email="ana@blog.com", password=PWD)
        assert User.objects.count() == 1


class TestUpdateUserService:
    def test_updates_only_given_fields(self, user_factory):
        user = user_factory(name="Velho")
        updated = update_user_service(user=user, name="Novo")
        user.refresh_from_db()
        assert updated.name == user.name == "Novo"

    def test_clear_name(self, user_factory):
        user = user_factory(name="Velho")
        update_user_service(user=user, name=None)
        user.refresh_from_db()
        assert user.name is None
