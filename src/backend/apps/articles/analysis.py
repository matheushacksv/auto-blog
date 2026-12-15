"""Análise determinística de artigo (SEO, estrutura e clichês), sem LLM e sem banco.

`analyze_article` é pura: quem chama informa quais slugs de `/artigos/...` existem publicados.
"""

import math
import re
import unicodedata
from collections import Counter
from collections.abc import Callable, Iterable

from apps.agents.seo import extract_visuals
from apps.agents.slop import detect_slop, slop_penalty
from core.text import WORDS_PER_MINUTE

INTERNAL_PREFIX = "/artigos/"
FAQ_HEADING = "perguntas frequentes"

STOPWORDS = frozenset("""
a o as os um uma uns umas de do da dos das em no na nos nas por para pra com sem sob sobre entre ate ao aos
a as e ou mas que se como quando onde qual quais quem cujo mais menos muito muita muitos muitas pouco poucos
ja nao sim so tambem ainda apenas seu sua seus suas meu minha meus minhas nosso nossa nossos nossas este esta
estes estas esse essa esses essas isto isso aquilo aquele aquela aqueles aquelas ele ela eles elas eu tu voce
voces nos lhe lhes me te ser estar ter haver foi sao era eram ha tem tinha pelo pela pelos pelas num numa
nuns numas dum duma ate apos desde durante contra ante cada todo toda todos todas outro outra outros outras
mesmo mesma tudo nada algo alguem ninguem qualquer vez entao porque pois sendo pode podem deve devem fazer
""".split())

_HEADING = re.compile(r"^(#{1,6})[ \t]+(.+?)[ \t#]*$")
_FENCE = re.compile(r"^\s*(```|~~~)")
_NON_PROSE = re.compile(r"^\s*(?:[-*+]\s|\d+[.)]\s|>|\||!\[|<|-{3,}|\*{3,}|_{3,})")
_LINK = re.compile(r"(?<!!)\[[^\]]*\]\(\s*<?([^)\s>]+)")
_AUTOLINK = re.compile(r"<(https?://[^>\s]+)>")
_LINK_TEXT = re.compile(r"!?\[([^\]]*)\]\([^)]*\)")
_INLINE_CODE = re.compile(r"`[^`\n]*`")
_WORD = re.compile(r"\w[\w'’-]*")
_MARKUP = re.compile(r"[*_`~>#|]")
_TOKEN = re.compile(r"\w+")
_COMBINING = re.compile("[\u0300-\u036f]")

WEIGHTS = {
    "title_length": 8, "meta_length": 8, "focus_keyword": 12, "direct_answer": 10, "headings": 10,
    "paragraphs": 4, "faq": 8, "internal_links": 10, "external_sources": 8, "slop": 12, "length": 6, "tags": 4,
    "visuals": 4,
}
LABELS = {
    "title_length": "Tamanho do título",
    "meta_length": "Tamanho da meta description",
    "focus_keyword": "Palavra-chave principal",
    "direct_answer": "Resposta direta no início",
    "headings": "Estrutura de títulos",
    "paragraphs": "Tamanho dos parágrafos",
    "faq": "Perguntas frequentes",
    "internal_links": "Links internos",
    "external_sources": "Fontes externas",
    "slop": "Clichês de IA",
    "length": "Tamanho do conteúdo",
    "tags": "Tags",
    "visuals": "Elementos visuais",
}
_POINTS = {"ok": 1.0, "warn": 0.5, "fail": 0.0}


def _fold(text: str) -> str:
    return _COMBINING.sub("", unicodedata.normalize("NFKD", text.casefold()))


def _tokens(text: str) -> list[str]:
    return _TOKEN.findall(_fold(text))


def _contains(haystack: list[str], needle: list[str]) -> bool:
    size = len(needle)
    if not size:
        return False
    first = needle[0]
    return any(
        haystack[index] == first and haystack[index:index + size] == needle
        for index in range(len(haystack) - size + 1)
    )


def _count(haystack: list[str], needle: list[str]) -> int:
    size = len(needle)
    first = needle[0]
    return sum(
        1 for index in range(len(haystack) - size + 1)
        if haystack[index] == first and haystack[index:index + size] == needle
    )


def _plain(text: str) -> str:
    return _MARKUP.sub(" ", _LINK_TEXT.sub(r"\1", text))


def _words(text: str) -> int:
    return len(_WORD.findall(_plain(text)))


def parse_markdown(content: str) -> dict:
    """Separa o Markdown em títulos, parágrafos de prosa e texto corrido, ignorando blocos de código."""
    headings, paragraphs, body, current = [], [], [], []

    def flush():
        if current and not _NON_PROSE.match(current[0]):
            paragraphs.append(" ".join(line.strip() for line in current))
        current.clear()

    in_fence = False
    for line in content.splitlines():
        if _FENCE.match(line):
            flush()
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        line = _INLINE_CODE.sub(" ", line)
        heading = _HEADING.match(line)
        if heading:
            flush()
            headings.append((len(heading.group(1)), heading.group(2).strip()))
            body.append(heading.group(2))
        elif not line.strip():
            flush()
        else:
            current.append(line)
            body.append(line)
    flush()
    return {"headings": headings, "paragraphs": paragraphs, "body": "\n".join(body)}


def extract_links(body: str) -> tuple[list[str], list[str]]:
    """(slugs internos únicos em ordem, URLs externas únicas em ordem)."""
    hrefs = [*_LINK.findall(body), *_AUTOLINK.findall(body)]
    internal, external = {}, {}
    for href in hrefs:
        if href.startswith(INTERNAL_PREFIX):
            slug = re.split(r"[#?/]", href[len(INTERNAL_PREFIX):], maxsplit=1)[0]
            if slug:
                internal.setdefault(slug, None)
        elif re.match(r"https?://", href, re.IGNORECASE):
            external.setdefault(href, None)
    return list(internal), list(external)


def detect_focus_keyword(title: str, body_tokens: list[str]) -> str | None:
    """N-grama (1 a 3 palavras, sem stopwords) do título mais frequente no conteúdo."""
    words = _WORD.findall(title)
    folded = [_fold(word) for word in words]
    best, best_key = None, None
    for size in (1, 2, 3):
        for start in range(len(words) - size + 1):
            gram = folded[start:start + size]
            if any(token in STOPWORDS or len(token) < 2 or not _TOKEN.fullmatch(token) for token in gram):
                continue
            occurrences = _count(body_tokens, gram)
            if not occurrences:
                continue
            key = (occurrences, size, -start)
            if best_key is None or key > best_key:
                best, best_key = " ".join(word.casefold() for word in words[start:start + size]), key
    return best


def _sentence(text: str) -> str:
    return f"{text[:1].upper()}{text[1:]}."


def _check(key: str, status: str, detail: str) -> dict:
    return {"key": key, "label": LABELS[key], "status": status, "detail": detail, "weight": WEIGHTS[key]}


def _range_check(key: str, value: int, ok: tuple[int, int], warn: tuple[int, int], unit: str) -> dict:
    if ok[0] <= value <= ok[1]:
        return _check(key, "ok", f"{value} {unit}, dentro do ideal ({ok[0]}–{ok[1]}).")
    status = "warn" if warn[0] <= value <= warn[1] else "fail"
    return _check(key, status, f"{value} {unit}; o ideal é de {ok[0]} a {ok[1]}.")


def _faq_questions(headings: list[tuple[int, str]]) -> list[str] | None:
    questions, inside = None, False
    for level, text in headings:
        if level == 2:
            inside = _fold(text).strip(" ?:") == FAQ_HEADING
            if inside:
                questions = []
        elif level == 3 and inside:
            questions.append(text)
    return questions


def _visuals_check(content: str) -> dict:
    visuals = extract_visuals(content)
    diagrams, callouts = visuals["diagrams"], visuals["callouts"]
    if not diagrams and not callouts:
        return _check("visuals", "ok", "Sem elementos visuais (opcional).")

    detail = (
        f"{len(diagrams)} diagrama{'' if len(diagrams) == 1 else 's'}, "
        f"{len(callouts)} destaque{'' if len(callouts) == 1 else 's'}."
    )
    problems = (item for item in diagrams + callouts if item["problem"])
    first = min(problems, key=lambda item: item["line"], default=None)
    if first:
        return _check("visuals", "warn", f"{detail} {first['problem']}")
    return _check("visuals", "ok", detail)


def analyze_article(
    *, title: str, excerpt: str = "", meta_description: str = "", content: str, tags: Iterable[str] = (),
    slug: str | None = None, published_slugs: Callable[[list[str]], set[str]] = lambda slugs: set(),
) -> dict:
    parsed = parse_markdown(content)
    headings, paragraphs, body = parsed["headings"], parsed["paragraphs"], parsed["body"]
    body_tokens = _tokens(body)
    word_count = _words(body)
    tags = list(tags)

    checks = [
        _range_check("title_length", len(title), (30, 60), (20, 70), "caracteres"),
        _range_check("meta_length", len(meta_description), (120, 155), (90, 160), "caracteres"),
    ]

    keyword = detect_focus_keyword(title, body_tokens)
    if keyword is None:
        checks.append(_check("focus_keyword", "fail", "Nenhuma palavra do título se repete no conteúdo."))
    else:
        needle = _tokens(keyword)
        first = paragraphs[0] if paragraphs else ""
        places = {
            "no título": True,
            "no primeiro parágrafo": _contains(_tokens(first), needle),
            "em algum subtítulo (##)": any(level == 2 and _contains(_tokens(text), needle) for level, text in headings),
            "na meta description": _contains(_tokens(meta_description), needle),
        }
        missing = [place for place, present in places.items() if not present]
        status = "ok" if not missing else "warn" if len(missing) <= 2 else "fail"
        detail = f"«{keyword}» aparece em todos os lugares." if not missing else (
            f"«{keyword}» não aparece {', nem '.join(missing)}."
        )
        checks.append(_check("focus_keyword", status, detail))

    first_words = _words(paragraphs[0]) if paragraphs else 0
    if 25 <= first_words <= 80:
        checks.append(_check("direct_answer", "ok", f"O primeiro parágrafo tem {first_words} palavras."))
    else:
        status = "warn" if 15 <= first_words <= 120 else "fail"
        detail = "Não há parágrafo de abertura." if not paragraphs else (
            f"O primeiro parágrafo tem {first_words} palavras; o ideal é de 25 a 80."
        )
        checks.append(_check("direct_answer", status, detail))

    h2 = [text for level, text in headings if level == 2]
    issues, seen_levels = [], 1
    if any(level == 1 for level, _ in headings):
        issues.append("há um título H1 no corpo")
    for level, _ in headings:
        if level > seen_levels + 1:
            issues.append("há salto de nível entre os títulos")
            break
        seen_levels = level
    if len(h2) < 2:
        issues.insert(0, f"só {len(h2)} subtítulo(s) ##; use ao menos 2")
    status = "ok" if not issues else "fail" if not h2 else "warn"
    checks.append(_check(
        "headings", status, f"{len(h2)} subtítulos ##, sem problemas." if not issues else _sentence("; ".join(issues)),
    ))

    long = sum(1 for paragraph in paragraphs if _words(paragraph) > 120)
    checks.append(_check(
        "paragraphs", "ok" if not long else "warn" if long <= 2 else "fail",
        "Nenhum parágrafo passa de 120 palavras." if not long else f"{long} parágrafo(s) passam de 120 palavras.",
    ))

    questions = _faq_questions(headings)
    if questions is None:
        checks.append(_check("faq", "fail", "Falta a seção «## Perguntas frequentes»."))
    elif 3 <= len(questions) <= 5:
        checks.append(_check("faq", "ok", f"{len(questions)} perguntas na seção."))
    else:
        checks.append(_check("faq", "warn", f"{len(questions)} pergunta(s) (###); use de 3 a 5."))

    internal, external = extract_links(body)
    internal = [item for item in internal if item != slug]
    existing = published_slugs(internal) if internal else set()
    broken = [f"{INTERNAL_PREFIX}{item}" for item in internal if item not in existing]
    if len(internal) >= 2 and not broken:
        checks.append(_check("internal_links", "ok", f"{len(internal)} links internos."))
    elif not internal:
        checks.append(_check("internal_links", "fail", "Nenhum link para outro artigo (/artigos/...); use ao menos 2."))
    else:
        detail = f"{len(internal)} link(s) interno(s); use ao menos 2."
        if broken:
            detail = f"{len(broken)} link(s) interno(s) quebrado(s): {', '.join(broken)}."
        checks.append(_check("internal_links", "warn", detail))

    checks.append(_check(
        "external_sources", "ok" if external else "fail",
        f"{len(external)} fonte(s) externa(s)." if external else "Nenhum link externo; cite ao menos uma fonte.",
    ))

    hits = detect_slop(f"{content}\n{title}\n{excerpt}")
    total = sum(hit["count"] for hit in hits)
    checks.append(_check(
        "slop", "ok" if not total else "warn" if total <= 2 else "fail",
        "Nenhum clichê encontrado." if not total else f"{total} clichê(s) encontrado(s).",
    ))

    checks.append(_check(
        "length", "ok" if word_count >= 600 else "warn",
        f"{word_count} palavras." if word_count >= 600 else f"{word_count} palavras; o ideal é 600 ou mais.",
    ))
    checks.append(_range_check("tags", len(tags), (3, 6), (1, 10), "tag(s)"))

    checks.append(_visuals_check(content))

    total_weight = sum(item["weight"] for item in checks)
    score = round(100 * sum(item["weight"] * _POINTS[item["status"]] for item in checks) / total_weight)
    return {
        "score": score,
        "word_count": word_count,
        "reading_minutes": max(1, math.ceil(word_count / WORDS_PER_MINUTE)),
        "checks": checks,
        "slop": {"hits": hits, "penalty": slop_penalty(hits)},
        "focus_keyword": keyword,
        "faq": [{"question": question} for question in questions or []],
        "links": {"internal": len(internal), "external": len(external), "broken_internal": broken},
    }
