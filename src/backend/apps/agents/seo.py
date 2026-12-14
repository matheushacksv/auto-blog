"""Normalizações determinísticas de SEO, sem chamadas a provedores."""

import re

from apps.agents.writer import GeneratedArticle

META_DESCRIPTION_MAX_LENGTH = 155
MAX_GENERATED_TAGS = 6
_INITIAL_H1 = re.compile(r"\A#[ \t]+([^\n]+)(?:\n+|$)")
_TRAILING_PUNCTUATION = " \t\r\n.,;:!?…–—-"


def _normalize_meta_description(description: str) -> str:
    if len(description) <= META_DESCRIPTION_MAX_LENGTH:
        return description

    shortened = description[:META_DESCRIPTION_MAX_LENGTH]
    # Se o corte divide uma palavra, remove apenas essa palavra parcial. Sem espaços,
    # não há palavra inteira anterior a preservar, então o limite rígido é suficiente.
    if not shortened[-1].isspace() and not description[META_DESCRIPTION_MAX_LENGTH].isspace():
        words = shortened.rsplit(maxsplit=1)
        if len(words) == 2:
            shortened = words[0]
    return shortened.rstrip(_TRAILING_PUNCTUATION)


def _normalize_tags(tags: list[str]) -> list[str]:
    normalized = []
    seen = set()
    for tag in tags:
        cleaned = tag.replace("#", "").strip().lower()
        if cleaned and cleaned not in seen:
            normalized.append(cleaned)
            seen.add(cleaned)
        if len(normalized) == MAX_GENERATED_TAGS:
            break
    return normalized


def _remove_repeated_title(content: str, title: str) -> str:
    stripped = content.lstrip()
    match = _INITIAL_H1.match(stripped)
    if match and match.group(1).strip().casefold() == title.strip().casefold():
        return stripped[match.end():]
    return content


def normalize_generated_article(article: GeneratedArticle) -> GeneratedArticle:
    """Devolve uma cópia normalizada; nunca rejeita nem muta o artigo recebido."""
    return article.model_copy(update={
        "meta_description": _normalize_meta_description(article.meta_description),
        "tags": _normalize_tags(article.tags),
        "content": _remove_repeated_title(article.content, article.title),
    })
