import pytest

from apps.articles.models import Category
from core.text import make_excerpt, plain_text, reading_time, unique_slug


class TestPlainText:
    def test_strips_markdown_and_collapses_whitespace(self):
        md = "# Título\n\n**negrito** e _itálico_ com `code` e [link](url)\n> citação"
        assert plain_text(md) == "Título negrito e itálico com code e link url citação"

    def test_empty(self):
        assert plain_text("") == ""


class TestMakeExcerpt:
    def test_short_text_is_returned_as_is(self):
        assert make_excerpt("## Olá mundo") == "Olá mundo"

    def test_long_text_is_cut_on_word_boundary_with_ellipsis(self):
        text = "palavra " * 100
        excerpt = make_excerpt(text, max_length=50)
        assert len(excerpt) <= 50
        assert excerpt.endswith("…")
        assert not excerpt.removesuffix("…").endswith(" ")
        assert all(w == "palavra" for w in excerpt.removesuffix("…").split())

    def test_exact_limit_is_not_cut(self):
        assert make_excerpt("a" * 10, max_length=10) == "a" * 10


class TestReadingTime:
    @pytest.mark.parametrize(
        ("words", "minutes"),
        [(0, 1), (1, 1), (200, 1), (201, 2), (400, 2), (401, 3)],
    )
    def test_minutes_rounded_up_with_minimum_one(self, words, minutes):
        assert reading_time("palavra " * words) == minutes

    def test_markdown_symbols_do_not_count_as_words(self):
        assert reading_time("# ## ### *** ---\n" * 300) == 1


@pytest.mark.django_db
class TestUniqueSlug:
    def test_slugifies_accents(self):
        assert unique_slug("Olá Mundo!", Category.objects.all()) == "ola-mundo"

    def test_adds_incremental_suffix(self):
        Category.objects.create(name="a", slug="python")
        Category.objects.create(name="b", slug="python-2")
        assert unique_slug("Python", Category.objects.all()) == "python-3"

    def test_exclude_allows_keeping_own_slug(self):
        own = Category.objects.create(name="a", slug="python")
        assert unique_slug("Python", Category.objects.all(), exclude=own) == "python"

    def test_fallback_when_value_has_no_slug_chars(self):
        assert unique_slug("!!!", Category.objects.all()) == "item"

    def test_respects_max_length_with_room_for_suffix(self):
        slug = unique_slug("x" * 500, Category.objects.all(), max_length=100)
        assert len(slug) <= 100 - 8
