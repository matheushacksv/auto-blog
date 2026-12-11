from typing import Self

from ninja import ModelSchema, Schema
from pydantic import EmailStr, model_validator

from apps.users.models import User


class UserOut(ModelSchema):
    class Meta:
        model = User
        fields = ["id", "email", "name", "is_active", "is_staff", "joined_at", "deactivate_at"]


class AuthorOut(ModelSchema):
    class Meta:
        model = User
        fields = ["id", "name"]


class CreateUser(Schema):
    email: EmailStr
    password: str
    repeat_password: str
    name: str | None = None

    @model_validator(mode="after")
    def _validate(self) -> Self:
        if self.password != self.repeat_password:
            raise ValueError("passwords do not match")
        self.email = self.email.strip().lower()
        if self.name is not None:
            self.name = self.name.strip() or None
        return self


class UpdateUser(Schema):
    name: str | None = None

    @model_validator(mode="after")
    def _validate(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("at least one field must be provided")
        if self.name is not None:
            self.name = self.name.strip() or None
        return self
