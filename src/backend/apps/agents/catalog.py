"""Provedores e modelos suportados pelos agentes de escrita.

O id do modelo é livre (para não travar quando sair um modelo novo), mas precisa ter o
formato do provedor. As sugestões alimentam o seletor do frontend.
"""

import re

PROVIDERS: dict[str, dict] = {
    "anthropic": {
        "label": "Anthropic (Claude)",
        "default_model": "claude-opus-5-5",
        "models": ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"],
        "pattern": re.compile(r"^claude-[a-z0-9][a-z0-9.\-]*$"),
    },
    "openai": {
        "label": "OpenAI (GPT)",
        "default_model": "gpt-5.4",
        "models": ["gpt-5.4", "gpt-5.4-mini"],
        "pattern": re.compile(r"^(gpt-|o\d)[a-z0-9.\-]*$"),
    },
}


def default_model(provider: str) -> str:
    return PROVIDERS[provider]["default_model"]


def is_valid_model(provider: str, model: str) -> bool:
    return bool(PROVIDERS[provider]["pattern"].match(model))


def catalog() -> list[dict]:
    return [
        {
            "provider": key,
            "label": p["label"],
            "default_model": p["default_model"],
            "models": p["models"],
            "pattern": p["pattern"].pattern,
        }
        for key, p in PROVIDERS.items()
    ]
