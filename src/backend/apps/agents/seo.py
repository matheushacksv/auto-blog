"""Normalizações determinísticas de SEO, sem chamadas a provedores."""

from __future__ import annotations

import re
from io import StringIO
from typing import TYPE_CHECKING

from markdown_it import MarkdownIt

if TYPE_CHECKING:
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


_MARKDOWN = MarkdownIt("commonmark", {"html": False}).enable("table")
_DIAGRAM_TYPES = {"flowchart", "graph", "mindmap", "timeline", "pie"}
_FORBIDDEN = re.compile(r"%%\{|click|<script|javascript:|href", re.I)
_CALLOUT = re.compile(r"\[!([^\]\n]*)\]([ \t]*)")
_MAX_DIAGRAM_ITEMS = 12
_FLOW_NODE = re.compile(r"(?:^|-->|---|-\.->|==>|&)\s*(?:\|[^|]*\|\s*)?([A-Za-z][\w]*)")
_FLOW_HEADER = re.compile(r"^(\s*(?:flowchart|graph)\s+)(LR|RL)\b", re.I)


def _diagram_items(kind: str, content: str) -> int:
    """Conta nós (fluxograma) ou itens (demais tipos), de forma aproximada e conservadora."""
    body = [line for line in content.splitlines()[1:] if line.strip() and not line.strip().startswith("%%")]
    if kind in {"flowchart", "graph"}:
        nodes = set()
        for line in body:
            nodes.update(_FLOW_NODE.findall(line.strip()))
        nodes -= {"subgraph", "end", "style", "classDef", "class", "linkStyle", "direction"}
        return len(nodes)
    return len(body)


def extract_visuals(markdown: str) -> dict[str, list[dict]]:
    """Usa as linhas do Markdown original (início inclusivo, fim exclusivo, base zero)."""
    diagrams, callouts = [], []
    if "mermaid" not in markdown.lower() and "[!" not in markdown:
        return {"diagrams": diagrams, "callouts": callouts}

    tokens = _MARKDOWN.parse(markdown)
    has_intro = in_faq = False
    valid_diagrams = valid_callouts = 0
    previous_callout = False
    for index, token in enumerate(tokens):
        if token.level == 0 and token.type == "heading_open" and token.tag in {"h1", "h2"}:
            heading = tokens[index + 1].content.casefold().strip(" ?:")
            in_faq = token.tag == "h2" and heading == "perguntas frequentes"
        if token.level == 0 and token.type == "paragraph_open":
            has_intro = True

        problem = ""
        if not has_intro:
            problem = "Use elementos visuais só depois do primeiro parágrafo."
        elif in_faq:
            problem = "Retire os elementos visuais das perguntas frequentes."

        if token.type == "fence" and token.info.lower().split(maxsplit=1)[:1] == ["mermaid"]:
            start, end = token.map
            words = token.content.split(maxsplit=1)
            kind = words[0] if words else ""
            if kind not in _DIAGRAM_TYPES:
                problem = "Tipo de diagrama inválido."
            elif len(token.content.splitlines()) > 40:
                problem = "Limite o diagrama a 40 linhas."
            elif _FORBIDDEN.search(token.content):
                problem = "O diagrama contém uma instrução proibida."
            elif _diagram_items(kind, token.content) > _MAX_DIAGRAM_ITEMS:
                problem = f"Limite o diagrama a {_MAX_DIAGRAM_ITEMS} itens."
            elif valid_diagrams >= 2:
                problem = "Use no máximo 2 diagramas."
            # A falta de resumo é um aviso editorial, não motivo para apagar o diagrama.
            valid = not problem
            if valid:
                valid_diagrams += 1
                previous_callout = False
                if index + 1 == len(tokens) or tokens[index + 1].type != "paragraph_open":
                    problem = "Inclua um parágrafo de resumo logo após o diagrama."
            diagrams.append({"type": kind, "line": start, "end": end, "valid": valid, "problem": problem})
        elif token.type == "blockquote_open" and tokens[index + 1].type == "paragraph_open":
            marker = _CALLOUT.match(tokens[index + 2].content)
            if not marker:
                previous_callout = False
                continue
            start, end = token.map
            kind = marker[1].upper()
            if kind == "ATENÇÃO":
                kind = "ATENCAO"
            if kind not in {"DICA", "ATENCAO", "EXEMPLO"}:
                problem = "Tipo de destaque inválido."
            elif valid_callouts >= 3:
                problem = "Use no máximo 3 destaques."
            elif previous_callout:
                problem = "Separe destaques seguidos com texto."
            valid = not problem
            previous_callout = valid
            if valid:
                valid_callouts += 1
            callouts.append({"type": kind, "line": start, "end": end, "valid": valid, "problem": problem})
        elif token.level == 0 and token.type != "blockquote_close":
            previous_callout = False
    return {"diagrams": diagrams, "callouts": callouts}


def _normalize_visuals(markdown: str, orient: bool = True) -> str:
    visuals = extract_visuals(markdown)
    if not visuals["diagrams"] and not visuals["callouts"]:
        return markdown
    # Os índices do MarkdownIt contam apenas CR, LF e CRLF, não separadores Unicode.
    lines = StringIO(markdown, newline="").readlines()
    for diagram in visuals["diagrams"]:
        if not diagram["valid"]:
            for index in range(diagram["line"], diagram["end"]):
                lines[index] = ""
            continue
        # Fluxograma horizontal com muitos nós fica ilegível no celular: vira vertical.
        header = diagram["line"] + 1
        content = "".join(lines[header:diagram["end"] - 1])
        if orient and header < len(lines) and _diagram_items(diagram["type"], content) > 4:
            lines[header] = _FLOW_HEADER.sub(r"\1TD", lines[header], count=1)
    for callout in visuals["callouts"]:
        index = callout["line"]
        if callout["valid"]:
            lines[index] = _CALLOUT.sub(f'[!{callout["type"]}]' + r"\2", lines[index], count=1)
            continue
        lines[index] = _CALLOUT.sub("", lines[index], count=1)
        if lines[index].strip() == ">" and index + 1 < callout["end"]:
            lines[index] = ""
            if not lines[index + 1].lstrip().startswith(">"):
                lines[index + 1] = "> " + lines[index + 1]
    return "".join(lines)


def normalize_generated_article(article: GeneratedArticle, *, orient_diagrams: bool = True) -> GeneratedArticle:
    """Devolve uma cópia normalizada; nunca rejeita nem muta o artigo recebido.

    `orient_diagrams=False` mantém a direção dos fluxogramas: vale para texto que passou por uma pessoa
    (aprovação, publicação de fluxo), que pode ter escolhido o horizontal de propósito.
    """
    return article.model_copy(update={
        "meta_description": _normalize_meta_description(article.meta_description),
        "tags": _normalize_tags(article.tags),
        "content": _normalize_visuals(_remove_repeated_title(article.content, article.title), orient_diagrams),
    })
