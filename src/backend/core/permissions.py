from core.exceptions import NotAllowed


def ensure_staff(user) -> None:
    if not (user and user.is_authenticated and user.is_staff):
        raise NotAllowed("staff permission required", code="staff_required")
