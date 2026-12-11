"""Testes unitários dos schemas (sem banco)."""

import pytest
from pydantic import ValidationError

from apps.users.schemas import CreateUser, UpdateUser

PWD = "S3nh@-Forte-123"


class TestCreateUser:
    def test_valid_payload_normalizes_email_and_name(self):
        data = CreateUser(email="  Ana@Example.COM ", password=PWD, repeat_password=PWD, name="  Ana  ")
        assert data.email == "ana@example.com"
        assert data.name == "Ana"

    def test_blank_name_becomes_none(self):
        assert CreateUser(email="a@b.com", password=PWD, repeat_password=PWD, name="   ").name is None

    def test_name_is_optional(self):
        assert CreateUser(email="a@b.com", password=PWD, repeat_password=PWD).name is None

    def test_passwords_must_match(self):
        with pytest.raises(ValidationError, match="passwords do not match"):
            CreateUser(email="a@b.com", password=PWD, repeat_password=PWD + "x")

    @pytest.mark.parametrize("email", ["", "sem-arroba", "a@", "@b.com"])
    def test_invalid_email(self, email):
        with pytest.raises(ValidationError):
            CreateUser(email=email, password=PWD, repeat_password=PWD)

    @pytest.mark.parametrize("missing", ["email", "password", "repeat_password"])
    def test_required_fields(self, missing):
        payload = {"email": "a@b.com", "password": PWD, "repeat_password": PWD}
        payload.pop(missing)
        with pytest.raises(ValidationError):
            CreateUser(**payload)


class TestUpdateUser:
    def test_requires_at_least_one_field(self):
        with pytest.raises(ValidationError, match="at least one field"):
            UpdateUser()

    def test_name_is_stripped(self):
        assert UpdateUser(name="  Bia ").name == "Bia"

    def test_explicit_null_is_allowed_to_clear_name(self):
        data = UpdateUser(name=None)
        assert data.model_dump(exclude_unset=True) == {"name": None}
