"""Detector determinístico de vícios de linguagem típicos de IA ("AI slop")."""

import re
import unicodedata

SLOP_PHRASES: tuple[str, ...] = (
    "no mundo atual",
    "nos dias de hoje",
    "na era digital",
    "cenário atual",
    "é importante ressaltar",
    "vale ressaltar",
    "vale destacar",
    "é fundamental",
    "em suma",
    "em resumo",
    "em conclusão",
    "por fim, mas não menos importante",
    "mergulhar",
    "mergulho profundo",
    "jornada",
    "desbloquear",
    "potencializar",
    "alavancar",
    "revolucionar",
    "divisor de águas",
    "virada de jogo",
    "no cenário em constante evolução",
    "cada vez mais",
    "sem sombra de dúvidas",
    "não é apenas",
    "mais do que nunca",
    "o céu é o limite",
    "neste artigo, vamos",
    "neste artigo você vai",
    "descubra como",
    "prepare-se",
    "robusto",
    "holístico",
    "sinergia",
    "tapeçaria",
    "navegar pelo",
    "é crucial",
    "de forma abrangente",
    "explorar o universo",
    "transformador",
    "faz sentido para você",
    "faz sentido pra você",
    "faz sentido para vocês",
    "faz sentido?",
)

PENALTY_PER_OCCURRENCE = 4
PENALTY_CAP = 30
EM_DASH_HIT = "travessão excessivo"
EM_DASHES_PER_WORDS = 150

_FENCED_CODE = re.compile(r"(```|~~~).*?\1", re.DOTALL)
_INLINE_CODE = re.compile(r"`[^`\n]*`")
_MARKDOWN_LINK = re.compile(r"!?\[[^\]]*\]\(([^)]*)\)")
_WHITESPACE = re.compile(r"\s+")
_WORD = re.compile(r"\b\w+\b")
_COMBINING = re.compile("[\u0300-\u036f]")


def _normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text)
    without_marks = _COMBINING.sub("", decomposed)
    return _WHITESPACE.sub(" ", without_marks.casefold()).strip()


_PATTERNS = tuple(
    (phrase, _normalize(phrase), re.compile(rf"(?<!\w){re.escape(_normalize(phrase))}(?!\w)"))
    for phrase in SLOP_PHRASES
)


def _strip_code_and_links(text: str) -> str:
    cleaned = _FENCED_CODE.sub(" ", text)
    cleaned = _INLINE_CODE.sub(" ", cleaned)
    # O texto do link é ignorado; só a URL permanece no material analisado.
    return _MARKDOWN_LINK.sub(r" \1 ", cleaned)


def detect_slop(text: str) -> list[dict]:
    """Devolve as expressões de slop encontradas, ordenadas por ocorrências."""
    cleaned = _strip_code_and_links(text or "")
    normalized = _normalize(cleaned)

    hits = []
    for phrase, needle, pattern in _PATTERNS:
        if needle not in normalized:
            continue
        count = len(pattern.findall(normalized))
        if count:
            hits.append({"phrase": phrase, "count": count})

    dashes = cleaned.count("—")
    words = len(_WORD.findall(normalized))
    if dashes and dashes * EM_DASHES_PER_WORDS > max(words, 1):
        hits.append({"phrase": EM_DASH_HIT, "count": dashes})

    hits.sort(key=lambda hit: hit["count"], reverse=True)
    return hits


def slop_penalty(hits: list[dict]) -> int:
    """Soma 4 pontos por ocorrência, com teto de 30."""
    total = sum(PENALTY_PER_OCCURRENCE * int(hit.get("count", 0)) for hit in hits)
    return min(PENALTY_CAP, total)
