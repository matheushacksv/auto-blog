import pytest

from core.exceptions import Conflict, InvalidData, NotAllowed, NotFound, ServiceError


@pytest.mark.parametrize(
    ("exc", "status"),
    [(ServiceError, 400), (InvalidData, 422), (Conflict, 409), (NotAllowed, 403), (NotFound, 404)],
)
def test_status_codes(exc, status):
    assert exc("x").status_code == status
    assert issubclass(exc, ServiceError)


def test_string_detail():
    exc = Conflict("já existe")
    assert exc.detail == "já existe"
    assert str(exc) == "já existe"


def test_list_detail_is_kept_and_joined_in_message():
    exc = InvalidData(["a", "b"])
    assert exc.detail == ["a", "b"]
    assert str(exc) == "a; b"


def test_code_and_field_are_optional_keyword_args():
    assert (Conflict("x").code, Conflict("x").field) == (None, None)
    exc = Conflict("x", code="slug_conflict", field="slug")
    assert (exc.code, exc.field) == ("slug_conflict", "slug")
