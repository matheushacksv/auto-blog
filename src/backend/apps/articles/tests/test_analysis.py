import time

import pytest

from apps.articles.analysis import analyze_article, detect_focus_keyword, extract_links, parse_markdown

FILLER = " ".join(["palavra"] * 30)
TITLE = "Como configurar o Django para produção com segurança"  # 51 caracteres
META = "Aprenda a configurar o Django para produção com segurança: variáveis de ambiente, banco, cache, logs e deploy passo a passo, sem sustos."


def block(word, count):
    return "\n\n".join(" ".join([word] * 100) for _ in range(count // 100))


def good_content(*, links=True, faq=True, extra=""):
    first = (
        "Configurar o Django para produção exige trocar o modo debug, proteger a chave secreta e definir "
        "os hosts permitidos antes de qualquer deploy, e este guia mostra cada ajuste com exemplos práticos."
    )
    parts = [first, "", "## Configurar o Django para produção", "", block("texto", 200), ""]
    parts += ["## Banco de dados", "", block("dados", 200), ""]
    if links:
        parts += ["Veja [cache](/artigos/cache-django) e [deploy](/artigos/deploy-django).",
                  "Fonte: [documentação](https://docs.djangoproject.com/).", ""]
    parts += ["## Segurança", "", block("ajuste", 300), ""]
    if faq:
        parts += ["## Perguntas frequentes", "", "### O que é debug?", "", "Resposta.", "",
                  "### O que é ALLOWED_HOSTS?", "", "Resposta.", "", "### Preciso de HTTPS?", "", "Sim.", ""]
    parts.append(extra)
    return "\n".join(parts)


def run(content=None, *, title=TITLE, meta=META, tags=("django", "python", "deploy"), existing=("cache-django", "deploy-django"), **extra):
    return analyze_article(
        title=title, meta_description=meta, content=good_content() if content is None else content,
        tags=list(tags), published_slugs=lambda slugs: {slug for slug in slugs if slug in existing}, **extra,
    )


def check(result, key):
    return next(item for item in result["checks"] if item["key"] == key)


def test_complete_article_scores_100():
    result = run()
    assert [item["key"] for item in result["checks"]] == [
        "title_length", "meta_length", "focus_keyword", "direct_answer", "headings", "paragraphs", "faq",
        "internal_links", "external_sources", "slop", "length", "tags", "visuals",
    ]
    assert all(item["status"] == "ok" for item in result["checks"]), result["checks"]
    assert sum(item["weight"] for item in result["checks"]) == 104
    assert result["score"] == 100
    assert result["focus_keyword"] in {"django", "produção", "configurar"}
    assert result["slop"] == {"hits": [], "penalty": 0}
    assert result["links"] == {"internal": 2, "external": 1, "broken_internal": []}
    assert [item["question"] for item in result["faq"]] == ["O que é debug?", "O que é ALLOWED_HOSTS?", "Preciso de HTTPS?"]
    assert result["word_count"] > 600 and result["reading_minutes"] == 4
    assert all(item["label"] and item["detail"] for item in result["checks"])


@pytest.mark.parametrize(("title", "status"), [
    ("A" * 45, "ok"), ("A" * 25, "warn"), ("A" * 65, "warn"), ("A" * 10, "fail"), ("A" * 100, "fail"), ("", "fail"),
])
def test_title_length(title, status):
    assert check(run(title=title), "title_length")["status"] == status


@pytest.mark.parametrize(("meta", "status"), [
    ("a" * 130, "ok"), ("a" * 100, "warn"), ("a" * 160, "warn"), ("a" * 50, "fail"), ("", "fail"),
])
def test_meta_length(meta, status):
    assert check(run(meta=meta), "meta_length")["status"] == status


def test_focus_keyword_is_most_frequent_title_ngram_in_content():
    keyword = detect_focus_keyword("Guia de Django para iniciantes", ["django"] * 5 + ["iniciantes"] * 2 + ["guia"])
    assert keyword == "django"
    assert detect_focus_keyword("Guia de Django", ["outro", "assunto"]) is None
    assert detect_focus_keyword("Segurança em APIs", ["seguranca", "em", "apis", "seguranca", "apis", "apis"]) == "apis"
    assert detect_focus_keyword("O que é isso", ["o", "que", "e", "isso"]) is None
    # empate de frequência: prefere o n-grama maior
    assert detect_focus_keyword("Cache Redis", ["cache", "redis"]) == "cache redis"


def test_focus_keyword_check_levels():
    ok = check(run(), "focus_keyword")
    assert ok["status"] == "ok"
    warn = check(run(meta="Um guia sem a palavra principal nem nada parecido " + "x" * 80), "focus_keyword")
    assert warn["status"] == "warn" and "meta description" in warn["detail"]
    content = "Abertura sem nada relevante.\n\n## Outro tema\n\nTexto sobre django aqui.\n"
    fail = check(run(content, meta="meta qualquer"), "focus_keyword")
    assert fail["status"] == "fail"
    none = check(run("texto completamente diferente do titulo"), "focus_keyword")
    assert none["status"] == "fail" and run("texto completamente diferente do titulo")["focus_keyword"] is None


def test_direct_answer():
    assert check(run(), "direct_answer")["status"] == "ok"
    assert check(run(" ".join(["a"] * 20) + "\n\n## Um\n\ntexto"), "direct_answer")["status"] == "warn"
    assert check(run(" ".join(["a"] * 5)), "direct_answer")["status"] == "fail"
    assert check(run(" ".join(["a"] * 200)), "direct_answer")["status"] == "fail"
    assert check(run("## Só título\n"), "direct_answer")["status"] == "fail"
    # listas e blocos de código não contam como parágrafo de abertura
    content = "- item\n- item\n\n```\ncódigo\n```\n\n" + " ".join(["palavra"] * 30)
    assert check(run(content), "direct_answer")["status"] == "ok"


def test_headings():
    assert check(run(), "headings")["status"] == "ok"
    one = check(run("Texto.\n\n## Único\n\ntexto"), "headings")
    assert one["status"] == "warn" and "ao menos 2" in one["detail"]
    assert check(run("Texto sem subtítulos."), "headings")["status"] == "fail"
    h1 = check(run("Texto.\n\n# Título no corpo\n\n## A\n\nx\n\n## B\n\ny"), "headings")
    assert h1["status"] == "warn" and "H1" in h1["detail"]
    skip = check(run("Texto.\n\n## A\n\n#### Pulou\n\n## B\n\ny"), "headings")
    assert skip["status"] == "warn" and "salto" in skip["detail"]
    orphan = check(run("Texto.\n\n### Sem h2 antes\n\n## A\n\n## B"), "headings")
    assert orphan["status"] == "warn"


def test_paragraphs():
    long = " ".join(["palavra"] * 130)
    assert check(run(good_content()), "paragraphs")["status"] == "ok"
    one = check(run(good_content(extra=long)), "paragraphs")
    assert one["status"] == "warn" and one["detail"].startswith("1 parágrafo")
    many = check(run(good_content(extra=f"{long}\n\n{long}\n\n{long}")), "paragraphs")
    assert many["status"] == "fail" and many["detail"].startswith("3 parágrafo")
    # lista longa não é parágrafo
    assert check(run(good_content(extra="- " + long)), "paragraphs")["status"] == "ok"


def test_faq():
    assert check(run(), "faq")["status"] == "ok"
    assert check(run(good_content(faq=False)), "faq")["status"] == "fail"
    two = good_content(faq=False) + "\n## Perguntas Frequentes\n\n### A?\n\nx\n\n### B?\n\ny\n"
    assert check(run(two), "faq")["status"] == "warn"
    six = good_content(faq=False) + "\n## Perguntas frequentes\n" + "".join(f"\n### P{i}?\n\nx\n" for i in range(6))
    assert check(run(six), "faq")["status"] == "warn"
    # ### depois de outro ## não conta
    other = good_content(faq=False) + "\n## Perguntas frequentes\n\n## Outro\n\n### A\n\n### B\n\n### C\n"
    assert check(run(other), "faq")["status"] == "warn"


def test_internal_links_and_broken():
    ok = run()
    assert check(ok, "internal_links")["status"] == "ok"
    assert check(run(good_content(links=False)), "internal_links")["status"] == "fail"
    one = good_content(links=False, extra="[a](/artigos/cache-django)")
    assert check(run(one), "internal_links")["status"] == "warn"
    broken = run(good_content(links=False, extra="[a](/artigos/cache-django) [b](/artigos/nao-existe#x) [c](/artigos/rascunho?y=1)"))
    assert broken["links"]["broken_internal"] == ["/artigos/nao-existe", "/artigos/rascunho"]
    assert broken["links"]["internal"] == 3
    item = check(broken, "internal_links")
    assert item["status"] == "warn" and "/artigos/nao-existe" in item["detail"]
    # link repetido conta uma vez; link para si mesmo é ignorado
    again = run(good_content(links=False, extra="[a](/artigos/cache-django) [b](/artigos/cache-django) [eu](/artigos/meu-slug)"), slug="meu-slug")
    assert again["links"] == {"internal": 1, "external": 0, "broken_internal": []}


def test_external_sources():
    assert check(run(), "external_sources")["status"] == "ok"
    without = run(good_content(links=False, extra="[a](/artigos/x) ![img](https://img.com/a.png)"))
    assert check(without, "external_sources")["status"] == "fail" and without["links"]["external"] == 0
    assert run(good_content(links=False, extra="<https://exemplo.com/fonte>"))["links"]["external"] == 1


def test_slop():
    assert check(run(), "slop")["status"] == "ok"
    two = run(good_content(extra="Vale ressaltar que, em suma, funciona."))
    assert check(two, "slop")["status"] == "warn"
    assert {hit["phrase"] for hit in two["slop"]["hits"]} == {"vale ressaltar", "em suma"}
    assert two["slop"]["penalty"] == 8
    many = run(good_content(extra="Vale ressaltar. Em suma. Mergulhar. Jornada. Cada vez mais."))
    assert check(many, "slop")["status"] == "fail" and many["slop"]["penalty"] == 20
    # clichê só em título conta
    assert check(run(title="Mergulhar no Django de forma completa agora"), "slop")["status"] == "warn"


def test_length_and_tags():
    assert check(run(), "length")["status"] == "ok"
    short = run("Texto curto de abertura.\n\n## A\n\nx\n\n## B\n\ny")
    assert check(short, "length")["status"] == "warn" and short["word_count"] < 600
    assert short["reading_minutes"] == 1
    for tags, status in [((), "fail"), (("a",), "warn"), (("a", "b", "c"), "ok"), tuple(("t%d" % i for i in range(7))) and (tuple("t%d" % i for i in range(7)), "warn")]:
        assert check(run(tags=tags), "tags")["status"] == status


def test_score_is_weighted_mean():
    result = run(tags=(), content=good_content(faq=False))
    expected = round(100 * (104 - 4 - 8) / 104)  # tags (4) e faq (8) com 0 pontos
    assert result["score"] == expected
    half = run(title="Django em produção rápido")  # warn em título: perde 4
    assert half["score"] == 96


def test_empty_article_does_not_crash():
    result = analyze_article(title="", content="")
    assert result["word_count"] == 0 and result["reading_minutes"] == 1
    assert result["focus_keyword"] is None and 0 <= result["score"] <= 100


def test_code_blocks_are_ignored():
    content = "Abertura " + " ".join(["palavra"] * 30) + "\n\n```md\n# H1 falso\n[x](/artigos/fantasma)\n```\n\n## A\n\nx\n\n## B\n\ny"
    result = run(content)
    assert result["links"]["internal"] == 0
    assert check(result, "headings")["status"] == "ok"


def test_parse_and_extract_helpers():
    parsed = parse_markdown("# T\n\nPrimeiro `código` aqui.\n\n- lista\n\n> citação\n\nSegundo [link](/artigos/a).")
    assert parsed["paragraphs"] == ["Primeiro   aqui.", "Segundo [link](/artigos/a)."]
    assert parsed["headings"] == [(1, "T")]
    assert extract_links("[a](/artigos/x/) [b](https://e.com) [c](mailto:a@b.c) ![i](https://i.com)") == (["x"], ["https://e.com"])


def test_performance_5000_words():
    words = ["django", "banco", "dados", "cache", "servidor", "deploy", "segurança", "teste", "código", "rede"]
    paragraphs = [" ".join(words[(i + j) % 10] for j in range(50)) for i in range(100)]
    content = "\n\n".join(
        ("## Seção %d\n\n" % index if index % 10 == 0 else "") + text for index, text in enumerate(paragraphs)
    )
    run(content)  # aquece caches de regex
    start = time.perf_counter()
    result = run(content)
    elapsed = time.perf_counter() - start
    assert result["word_count"] >= 5000
    assert elapsed < 0.1, f"{elapsed:.3f}s"


@pytest.mark.parametrize(("body", "status", "detail"), [
    ("", "ok", "Sem elementos visuais (opcional)."),
    ("```mermaid\npie\n```\nResumo.\n\n> [!DICA]\n> Texto.", "ok", "1 diagrama, 1 destaque."),
    ("```mermaid\npie\n```\n## Outra seção", "warn", "resumo"),
    ("```mermaid\npie\n```\nResumo.\n\n" * 3, "warn", "máximo 2"),
    ("> [!DICA]\n> Algo.\n\nTexto.\n\n" * 4, "warn", "máximo 3"),
    ("> [!DICA]\n> Algo.\n\n" * 2, "warn", "seguidos"),
    ("> [!OUTRO]\n> Algo.\n\n```mermaid\npie\n```", "warn", "Tipo de destaque inválido."),
    ("```mermaid\nsequenceDiagram\n```\nResumo.", "warn", "Tipo de diagrama inválido."),
])
def test_visuals(body, status, detail):
    item = check(run("Abertura.\n\n" + body), "visuals")
    assert item["label"] == "Elementos visuais" and item["weight"] == 4
    assert item["status"] == status and detail in item["detail"]
