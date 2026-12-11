import pytest
from pydantic import ValidationError

from apps.credentials.schemas import CredentialIn

ANTHROPIC = "sk-ant-api03-" + "a" * 40
OPENAI = "sk-proj-" + "b" * 40


@pytest.mark.parametrize(("provider", "key"), [("anthropic", ANTHROPIC), ("openai", OPENAI), ("openai", "sk-" + "c" * 30)])
def test_valid(provider, key):
    assert CredentialIn(provider=provider, api_key=f"  {key}\n").api_key == key


@pytest.mark.parametrize(
    ("provider", "key", "message"),
    [
        ("anthropic", OPENAI, "does not look like a anthropic"),
        ("openai", "pk-" + "x" * 30, "does not look like a openai"),
        ("openai", "sk-curta", "invalid format"),
        ("openai", "sk-" + "x" * 20 + " espaço", "invalid format"),
        ("openai", "sk-" + "x" * 20 + "$", "invalid format"),
    ],
)
def test_invalid(provider, key, message):
    with pytest.raises(ValidationError, match=message):
        CredentialIn(provider=provider, api_key=key)


def test_unknown_provider():
    with pytest.raises(ValidationError):
        CredentialIn(provider="google", api_key=OPENAI)


def test_key_is_hidden_from_repr():
    assert ANTHROPIC not in repr(CredentialIn(provider="anthropic", api_key=ANTHROPIC))
