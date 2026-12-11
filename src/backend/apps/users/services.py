from django.contrib.auth.password_validation import validate_password
from django.db import IntegrityError, transaction

from apps.users.models import User
from core.exceptions import Conflict


def create_user_service(email: str, password: str, name: str | None = None) -> User:
    validate_password(password=password, user=User(email=email, name=name))
    try:
        with transaction.atomic():
            return User.objects.create_user(email=email, password=password, name=name)
    except IntegrityError as exc:
        raise Conflict("user already exists", code="email_conflict", field="email") from exc


def update_user_service(user: User, **fields) -> User:
    for attr, value in fields.items():
        setattr(user, attr, value)
    user.save(update_fields=list(fields))
    return user
