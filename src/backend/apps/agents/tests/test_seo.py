import pytest

from apps.agents.seo import extract_visuals, normalize_generated_article
from apps.agents.writer import GeneratedArticle


def article(**changes) -> GeneratedArticle:
    data = {
        "title": "Guia de SEO",
        "excerpt": "Resumo.",
        "meta_description": "Descrição curta.",
        "content": "## Abertura\n\nResposta direta.",
        "tags": ["SEO"],
    }
    return GeneratedArticle(**{**data, **changes})


def test_meta_description_with_exactly_155_characters_is_unchanged():
    description = "a" * 155
    assert normalize_generated_article(article(meta_description=description)).meta_description == description


def test_long_meta_description_ends_on_a_whole_word_without_loose_punctuation():
    description = "palavra " * 19 + "final,;"
    normalized = normalize_generated_article(article(meta_description=description)).meta_description
    assert normalized == "palavra " * 18 + "palavra"
    assert len(normalized) <= 155


def test_long_meta_description_without_spaces_uses_the_hard_limit():
    assert normalize_generated_article(article(meta_description="a" * 200)).meta_description == "a" * 155


def test_tags_are_lowercase_without_hashes_duplicates_or_more_than_six_items():
    tags = ["#Django", "django", " IA ", "#ia", "Python", "#Python", "SEO", "GEO", "Extra", "Sétima"]
    assert normalize_generated_article(article(tags=tags)).tags == ["django", "ia", "python", "seo", "geo", "extra"]


def test_initial_h1_repeating_the_title_is_removed():
    generated = article(content="# Guia de SEO\n\n## Abertura\n\nResposta direta.")
    assert normalize_generated_article(generated).content == "## Abertura\n\nResposta direta."


def test_initial_h1_with_another_title_is_preserved():
    generated = article(content="# Outro título\n\nTexto")
    assert normalize_generated_article(generated).content == generated.content


def test_normalization_does_not_mutate_the_original_article():
    generated = article(content="# Guia de SEO\n\nTexto", tags=["#SEO"])
    normalize_generated_article(generated)
    assert generated.content.startswith("# Guia de SEO") and generated.tags == ["#SEO"]


def normalize(content):
    return normalize_generated_article(article(content=content)).content


@pytest.mark.parametrize("kind", ["flowchart", "graph", "mindmap", "timeline", "pie"])
def test_diagram_types_and_line_limit(kind):
    content = f"Introdução.\n\n```mermaid\n{kind}\n" + "%% item\n" * 39 + "```\nResumo."
    assert normalize(content) == content
    assert normalize(content.replace("%% item", "%% linha\n%% item", 1)) == "Introdução.\n\nResumo."


@pytest.mark.parametrize("body", ["sequenceDiagram", "", "pie\n%%{init}", "graph\nCLICK a", "pie\n<Script",
                                  "pie\nJavaScript:", "pie\nhref"])
def test_unsafe_or_unknown_diagram_removed_without_using_quota(body):
    allowed = "```mermaid\nflowchart LR\nA --> B\n```\nResumo.\n" * 2
    content = f"Texto.\n```mermaid\n{body}\n```\n{allowed}```mermaid\npie\n```\nFim."
    assert normalize(content) == f"Texto.\n{allowed}Fim."


def test_opening_faq_and_next_section():
    diagram = "```mermaid\npie\n```\n"
    quote = "> [!DICA]\n> Texto.\n\n"
    faq = "Resposta direta.\n\n## Perguntas frequentes\n### Quando?\n\n"
    end = "## Conclusão\n" + diagram + "Resumo.\n\n" + quote
    assert normalize((diagram + quote) + faq + diagram + quote + end) == "> Texto.\n\n" + faq + "> Texto.\n\n" + end


def test_callout_markers_limits_and_adjacent_quotes():
    content = ("Início.\n\n> [!OUTRO]\n> Um.\n\n> [!ATENÇÃO]\n> Dois.\n\n> [!DICA]\n> Três.\n\n"
               "Texto.\n\n> [!DICA]\n> Quatro.\n\nTexto.\n\n> [!EXEMPLO]\n> Cinco.\n\nTexto.\n\n> [!DICA]\n> Seis.")
    expected = ("Início.\n\n> Um.\n\n> [!ATENCAO]\n> Dois.\n\n> Três.\n\n"
                "Texto.\n\n> [!DICA]\n> Quatro.\n\nTexto.\n\n> [!EXEMPLO]\n> Cinco.\n\nTexto.\n\n> Seis.")
    assert normalize(content) == expected
    assert normalize(expected) == expected


def test_visual_positions_ignore_markdown_examples():
    example = "````md\n```mermaid\ninvalid\n```\n> [!DICA]\n````\n"
    content = example + "Texto.\n\n> [!ATENÇÃO]\n> Alerta.\n\n```mermaid\ninvalid\n```"
    visuals = extract_visuals(content)
    callout, = visuals["callouts"]
    diagram, = visuals["diagrams"]
    assert (callout["type"], callout["line"], callout["valid"]) == ("ATENCAO", 8, True)
    assert (diagram["type"], diagram["line"], diagram["valid"]) == ("invalid", 11, False)
    assert normalize(content).startswith(example)


def test_marker_removal_preserves_inline_and_lazy_quotes_and_line_endings():
    content = "Texto.\u2028Detalhe.\r\n\r\n> [!OUTRO] Um.\r\n\r\n> [!OUTRO]\r\nDois."
    assert normalize(content) == "Texto.\u2028Detalhe.\r\n\r\n> Um.\r\n\r\n> Dois."


def _flow(direction, nodes):
    edges = "\n".join(f"  N{i} --> N{i + 1}" for i in range(nodes - 1))
    return f"Resposta direta.\n\n```mermaid\nflowchart {direction}\n{edges}\n```\n\nResumo do fluxo.\n"


def test_wide_horizontal_flowchart_becomes_vertical():
    out = normalize_generated_article(article(content=_flow("LR", 6))).content
    assert "flowchart TD" in out and "flowchart LR" not in out


def test_short_horizontal_flowchart_stays_horizontal():
    out = normalize_generated_article(article(content=_flow("LR", 4))).content
    assert "flowchart LR" in out


def test_reviewed_text_keeps_horizontal_flowchart():
    out = normalize_generated_article(article(content=_flow("LR", 6)), orient_diagrams=False).content
    assert "flowchart LR" in out


def test_diagram_with_more_than_12_items_is_removed():
    out = normalize_generated_article(article(content=_flow("TD", 13))).content
    assert "```mermaid" not in out and "Resumo do fluxo." in out


def test_mindmap_item_limit_counts_lines():
    items = "\n".join(f"    Item {i}" for i in range(12))
    content = f"Resposta direta.\n\n```mermaid\nmindmap\n  root((Tema))\n{items}\n```\n\nResumo.\n"
    assert "```mermaid" not in normalize_generated_article(article(content=content)).content
