from types import SimpleNamespace

import pytest
from django.contrib.auth.models import AnonymousUser

from core.exceptions import NotAllowed
from core.permissions import ensure_staff


def _user(is_staff: bool = False, is_authenticated: bool = True):
    return SimpleNamespace(is_authenticated=is_authenticated, is_staff=is_staff)


@pytest.mark.parametrize(
    "user",
    [None, AnonymousUser(), _user(), _user(is_staff=True, is_authenticated=False)],
    ids=["none", "anonymous", "authenticated-non-staff", "staff-flag-but-not-authenticated"],
)
def test_non_staff_is_denied(user):
    with pytest.raises(NotAllowed):
        ensure_staff(user)


def test_staff_is_allowed():
    ensure_staff(_user(is_staff=True))
