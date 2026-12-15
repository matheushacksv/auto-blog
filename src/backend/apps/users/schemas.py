from typing import Literal, Self

from ninja import ModelSchema, Schema
from pydantic import EmailStr, Field, model_validator

from apps.personas.schemas import AvatarFocus
from apps.users.models import User


class UserOut(ModelSchema):
    class Meta:
        model = User
        fields = ["id", "email", "name", "is_active", "is_staff", "joined_at", "deactivate_at"]


class AuthorOut(ModelSchema):
    slug: str | None = None
    role: str = ""
    avatar_url: str | None = None
    avatar_focus: AvatarFocus | None = None
    bio: str = ""
    kind: Literal["persona", "user"] = "user"

    class Meta:
        model = User
        fields = ["id", "name"]


class AdminUserOut(UserOut):
    is_superuser: bool
    must_change_password: bool


class PasswordInput(Schema):
    password: str = Field(min_length=1, max_length=128)
    repeat_password: str = Field(min_length=1, max_length=128)

    @model_validator(mode="after")
    def matching(self):
        if self.password != self.repeat_password:
            raise ValueError("passwords do not match")
        return self


class ResetPasswordInput(PasswordInput):
    uid: str = Field(max_length=64)
    token: str = Field(max_length=128)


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


class CreateAdministrator(CreateUser):
    email: EmailStr = Field(max_length=254)
    name: str | None = Field(default=None, max_length=100)
    password: str = Field(max_length=128)
    repeat_password: str = Field(max_length=128)


class UpdateAdministrator(Schema):
    action: Literal["deactivate", "reactivate", "promote", "demote"]


class UpdateUser(Schema):
    name: str | None = None

    @model_validator(mode="after")
    def _validate(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("at least one field must be provided")
        if self.name is not None:
            self.name = self.name.strip() or None
        return self
