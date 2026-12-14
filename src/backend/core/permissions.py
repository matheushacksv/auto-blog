from core.exceptions import NotAllowed


def ensure_staff(user) -> None:
    if not (user and user.is_authenticated and user.is_staff):
        raise NotAllowed("staff permission required", code="staff_required")


def ensure_superuser(user) -> None:
    ensure_staff(user)
    if not (user.is_active and user.is_superuser):
        raise NotAllowed("superuser permission required", code="superuser_required")
