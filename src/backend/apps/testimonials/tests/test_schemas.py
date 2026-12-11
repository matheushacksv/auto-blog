import pytest
from pydantic import ValidationError

from apps.testimonials import schemas

VALID = {"customer_name": "Ana", "quote": "ótimo"}


def make(**kw):
    return schemas.TestimonialIn(**{**VALID, **kw})


def test_in_defaults():
    t = make()
    assert (t.status, t.position, t.photo_url, t.role, t.highlight) == ("draft", 0, None, "", "")


def test_in_normalizes_text():
    t = make(
        customer_name="  Ana   Souza ", role=" Diretor   comercial", company="  Acme  Ltda ",
        quote="  texto  \n", highlight=" +38% ", highlight_label=" em  conversão ",
    )
    assert t.customer_name == "Ana Souza"
    assert t.role == "Diretor comercial"
    assert t.company == "Acme Ltda"
    assert t.quote == "texto"
    assert t.highlight == "+38%"
    assert t.highlight_label == "em conversão"


@pytest.mark.parametrize(
    "payload",
    [
        {"customer_name": ""},
        {"customer_name": "   "},
        {"customer_name": "x" * 121},
        {"quote": ""},
        {"quote": "   "},
        {"quote": "x" * 601},
        {"role": "x" * 121},
        {"company": "x" * 121},
        {"highlight": "x" * 41},
        {"highlight_label": "x" * 81, "highlight": "1"},
        {"highlight_label": "algo"},
        {"photo_url": "nao-url"},
        {"photo_url": "https://img.com/" + "a" * 500},
        {"status": "archived"},
        {"position": -1},
    ],
)
def test_in_rejects(payload):
    with pytest.raises(ValidationError):
        make(**payload)


def test_in_quote_limit_is_after_strip():
    assert make(quote="  " + "x" * 600 + "  ").quote == "x" * 600


def test_patch_only_normalizes_sent_fields():
    p = schemas.TestimonialPatch(customer_name="  Ana   B ", quote=" q ")
    assert p.model_dump(exclude_unset=True) == {"customer_name": "Ana B", "quote": "q"}


def test_patch_normalizes_optional_text_fields():
    p = schemas.TestimonialPatch(role=" a  b ", company=" c  d ", highlight=" 1 ", highlight_label=" x  y ")
    assert p.model_dump(exclude_unset=True) == {"role": "a b", "company": "c d", "highlight": "1", "highlight_label": "x y"}


def test_patch_allows_null_photo():
    p = schemas.TestimonialPatch(photo_url=None)
    assert p.model_dump(exclude_unset=True) == {"photo_url": None}


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"customer_name": None},
        {"quote": None},
        {"status": None},
        {"position": None},
        {"role": None},
        {"customer_name": "   "},
        {"quote": "   "},
        {"quote": "x" * 601},
        {"position": -1},
        {"photo_url": "nao-url"},
        {"photo_url": "https://img.com/" + "a" * 500},
        {"highlight": "", "highlight_label": "algo"},
    ],
)
def test_patch_rejects(payload):
    with pytest.raises(ValidationError):
        schemas.TestimonialPatch(**payload)


def test_patch_highlight_pair_ok():
    p = schemas.TestimonialPatch(highlight="+1", highlight_label="x")
    assert p.highlight == "+1"


def test_in_story_fields_normalized():
    t = make(slug=" Meu Case Único ", title="  Como   a X  organizou ", content="\n## Sub\n\ntexto  \n", cover_image_url="https://a.com/c.png")
    assert t.slug == "meu-case-unico"
    assert t.title == "Como a X organizou"
    assert t.content == "## Sub\n\ntexto"
    assert str(t.cover_image_url) == "https://a.com/c.png"


def test_in_story_defaults():
    t = make()
    assert (t.slug, t.title, t.content, t.cover_image_url) == (None, "", "", None)


@pytest.mark.parametrize(
    "payload",
    [{"slug": "   "}, {"slug": "!!!"}, {"slug": "x" * 256}, {"title": "x" * 161}, {"cover_image_url": "nao-url"},
     {"cover_image_url": "https://img.com/" + "a" * 500}],
)
def test_in_story_rejects(payload):
    with pytest.raises(ValidationError):
        make(**payload)


def test_patch_story_fields():
    p = schemas.TestimonialPatch(slug="Novo Slug", title=" a  b ", content=" x \n", cover_image_url=None)
    assert p.model_dump(exclude_unset=True) == {"slug": "novo-slug", "title": "a b", "content": "x", "cover_image_url": None}


@pytest.mark.parametrize(
    "payload",
    [{"slug": None}, {"slug": "  "}, {"title": None}, {"content": None}, {"cover_image_url": "nao-url"},
     {"cover_image_url": "https://img.com/" + "a" * 500}],
)
def test_patch_story_rejects(payload):
    with pytest.raises(ValidationError):
        schemas.TestimonialPatch(**payload)
