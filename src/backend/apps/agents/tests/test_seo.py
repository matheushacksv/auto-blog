from apps.agents.seo import normalize_generated_article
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
