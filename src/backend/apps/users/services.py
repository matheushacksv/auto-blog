from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction

from apps.users.models import User
from core.exceptions import Conflict, InvalidData
from core.permissions import ensure_superuser


def create_user_service(email: str, password: str, name: str | None = None) -> User:
    return _create_user(email, password, name)


def list_administrators_service(actor):
    ensure_superuser(actor)
    return User.objects.filter(is_staff=True).order_by("email", "pk")


def create_administrator_service(actor, *, email: str, password: str, name: str | None = None) -> User:
    ensure_superuser(actor)
    try:
        return _create_user(email, password, name, is_staff=True)
    except ValidationError as exc:
        raise InvalidData("password rejected", code="password_invalid", field="password") from exc


def _create_user(email: str, password: str, name: str | None, *, is_staff: bool = False) -> User:
    validate_password(password=password, user=User(email=email, name=name))
    try:
        with transaction.atomic():
            return User.objects.create_user(email=email, password=password, name=name, is_staff=is_staff)
    except IntegrityError as exc:
        raise Conflict("user already exists", code="email_conflict", field="email") from exc


def update_user_service(user: User, **fields) -> User:
    for attr, value in fields.items():
        setattr(user, attr, value)
    user.save(update_fields=list(fields))
    return user
