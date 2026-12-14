from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.contrib.auth.tokens import default_token_generator
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from django.utils.encoding import force_bytes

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
        return _create_user(email, password, name, is_staff=True, must_change_password=True)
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
    elif action == "demote":
        if account.pk == actor.pk:
            raise Conflict("cannot demote your own account", code="administrator_self_demote")
        if account.is_superuser:
            account.is_superuser = False
            account.session_version += 1
            account.save(update_fields=["is_superuser", "session_version"])
    return account


def _create_user(email: str, password: str, name: str | None, *, is_staff: bool = False, must_change_password: bool = False) -> User:
    validate_password(password=password, user=User(email=email, name=name))
    try:
        with transaction.atomic():
            return User.objects.create_user(email=email, password=password, name=name, is_staff=is_staff, must_change_password=must_change_password)
    except IntegrityError as exc:
        raise Conflict("user already exists", code="email_conflict", field="email") from exc


def update_user_service(user: User, **fields) -> User:
    for attr, value in fields.items():
        setattr(user, attr, value)
    user.save(update_fields=list(fields))
    return user


def reset_link_service(actor, administrator_id):
    ensure_superuser(actor)
    account = User.objects.filter(pk=administrator_id, is_staff=True, is_active=True).first()
    if not account:
        raise NotFound("administrator not found", code="administrator_not_found")
    return {"uid": urlsafe_base64_encode(force_bytes(account.pk)), "token": default_token_generator.make_token(account)}


@transaction.atomic
def set_password_service(user, password):
    account = User.objects.select_for_update().get(pk=user.pk)
    try:
        validate_password(password, user=account)
    except ValidationError as exc:
        raise InvalidData("password rejected", code="password_invalid", field="password") from exc
    if account.check_password(password):
        raise InvalidData("choose a different password", code="password_same", field="password")
    account.set_password(password)
    account.must_change_password = False
    account.session_version += 1
    account.save(update_fields=["password", "must_change_password", "session_version"])


@transaction.atomic
def reset_password_service(uid, token, password):
    try:
        account = User.objects.select_for_update().get(pk=urlsafe_base64_decode(uid).decode(), is_staff=True, is_active=True)
    except (ValueError, UnicodeDecodeError, User.DoesNotExist, OverflowError):
        raise InvalidData("invalid or expired reset link", code="invalid_reset_link")
    if not default_token_generator.check_token(account, token):
        raise InvalidData("invalid or expired reset link", code="invalid_reset_link")
    set_password_service(account, password)
