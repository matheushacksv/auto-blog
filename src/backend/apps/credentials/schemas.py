import re
from typing import Literal, Self

from ninja import ModelSchema, Schema
from pydantic import Field, model_validator

from apps.credentials.models import ProviderCredential

ProviderName = Literal["anthropic", "openai"]

KEY_PREFIXES: dict[str, tuple[str, ...]] = {
    "anthropic": ("sk-ant-",),
    "openai": ("sk-",),
}
_KEY_CHARS = re.compile(r"^[A-Za-z0-9_\-]+$")


class CredentialOut(ModelSchema):
    class Meta:
        model = ProviderCredential
        fields = ["provider", "key_hint", "created_at", "updated_at"]


class CredentialIn(Schema):
    provider: ProviderName
    api_key: str = Field(min_length=1, max_length=400, repr=False)

    @model_validator(mode="after")
    def _validate(self) -> Self:
        self.api_key = self.api_key.strip()
        if not _KEY_CHARS.match(self.api_key) or len(self.api_key) < 20:
            raise ValueError("api_key has an invalid format")
        if not self.api_key.startswith(KEY_PREFIXES[self.provider]):
            raise ValueError(f"this does not look like a {self.provider} API key")
        return self
