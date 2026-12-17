from apps.agents.slop import SLOP_PHRASES, detect_slop, slop_penalty


def phrases_hits(text):
    return {hit["phrase"]: hit["count"] for hit in detect_slop(text)}


def test_detects_accents_case_and_reports_counts_sorted():
    hits = detect_slop(
        "NESTE ARTIGO, VAMOS mostrar. É IMPORTANTE RESSALTAR que não é apenas isso. "
        "Vale ressaltar: neste artigo, vamos ao ponto."
    )
    assert hits[0] == {"phrase": "neste artigo, vamos", "count": 2}
    by_phrase = {hit["phrase"]: hit["count"] for hit in hits}
    assert by_phrase["é importante ressaltar"] == 1
    assert by_phrase["vale ressaltar"] == 1
    assert by_phrase["não é apenas"] == 1
    counts = [hit["count"] for hit in hits]
    assert counts == sorted(counts, reverse=True)


def test_word_boundaries_ignore_inflected_words():
    assert detect_slop("As jornadas dos heróis foram robustas.") == []
    assert phrases_hits("A jornada foi um processo robusto.") == {"jornada": 1, "robusto": 1}


def test_ignores_code_blocks_and_inline_code():
    text = (
        "## Exemplo\n\n"
        "```python\nprint('no mundo atual')\nsinergia = 1\n```\n\n"
        "Use `alavancar` no código.\n\n"
        "Texto final com desbloquear."
    )
    assert phrases_hits(text) == {"desbloquear": 1}


def test_ignores_link_text_and_keeps_only_url():
    text = "Veja [uma jornada completa](https://example.com/alavancar) e siga."
    assert phrases_hits(text) == {"alavancar": 1}
    assert detect_slop("[jornada](https://example.com/guia)") == []


def test_em_dash_hit_only_when_more_than_one_per_150_words():
    one_dash = " ".join(["palavra"] * 150) + " — fim"
    none = {hit["phrase"] for hit in detect_slop(one_dash)}
    assert "travessão excessivo" not in none

    two_dashes = " ".join(["palavra"] * 150) + " — meio — fim"
    hits = {hit["phrase"]: hit["count"] for hit in detect_slop(two_dashes)}
    assert hits["travessão excessivo"] == 2


def test_penalty_is_four_per_occurrence_with_cap_of_30():
    assert slop_penalty([]) == 0
    assert slop_penalty([{"phrase": "jornada", "count": 2}, {"phrase": "sinergia", "count": 1}]) == 12
    assert slop_penalty([{"phrase": "jornada", "count": 100}]) == 30


def test_phrase_list_has_required_size():
    assert len(SLOP_PHRASES) >= 40
    assert all(phrase == phrase.lower() for phrase in SLOP_PHRASES)


def test_detects_faz_sentido_sales_cliche():
    hits = detect_slop('Vendedor: "Isso faz sentido para você?" Cliente: "Faz sentido?"')
    phrases = {hit["phrase"] for hit in hits}
    assert "faz sentido para você" in phrases
    assert "faz sentido?" in phrases
    assert detect_slop("Quando faz sentido dar desconto") == []
