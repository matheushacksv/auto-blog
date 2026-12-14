from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.users.models import User
from core.exceptions import Conflict, InvalidData, NotAllowed, NotFound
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


@transaction.atomic
def update_administrator_service(actor, administrator_id: int, action: str) -> User:
    ensure_superuser(actor)
    # Lock both accounts in a stable order so concurrent requests cannot disable each other's access.
    accounts = {
        user.pk: user
        for user in User.objects.select_for_update().filter(pk__in=(actor.pk, administrator_id)).order_by("pk")
    }
    current_actor = accounts.get(actor.pk)
    ensure_superuser(current_actor)
    if current_actor.session_version != actor.session_version:
        raise NotAllowed("user session was revoked", code="superuser_required")

    account = accounts.get(administrator_id)
    if account is None or not account.is_staff:
        raise NotFound("administrator not found", code="administrator_not_found")

    if action == "deactivate":
        if account.pk == actor.pk:
            raise Conflict("cannot deactivate your own account", code="administrator_self_deactivate")
        if account.is_active:
            account.is_active = False
            account.deactivate_at = timezone.now()
            account.session_version += 1
            account.save(update_fields=["is_active", "deactivate_at", "session_version"])
    elif action == "reactivate":
        if not account.is_active:
            account.is_active = True
            account.deactivate_at = None
            account.session_version += 1
            account.save(update_fields=["is_active", "deactivate_at", "session_version"])
    elif action == "promote":
        if not account.is_active:
            raise Conflict("administrator is inactive", code="administrator_inactive")
        if not account.is_superuser:
            account.is_superuser = True
            account.session_version += 1
            account.save(update_fields=["is_superuser", "session_version"])
    return account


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
