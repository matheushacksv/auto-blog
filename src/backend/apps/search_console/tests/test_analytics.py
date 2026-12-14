from datetime import timedelta

import pytest
from django.utils import timezone

from apps.agents.writer import WritingBrief, build_writing_prompt
from apps.search_console.analytics import overview, refresh_candidates, topic_opportunities
from apps.search_console.tests.conftest import add_page, add_query

pytestmark = pytest.mark.django_db


def old_article(article_factory, title, *, days=100, **extra):
    return article_factory(title, published_at=timezone.now() - timedelta(days=days), **extra)


def brief(**extra):
    return WritingBrief(
        agent_name="A", instructions="x", language="pt-BR", provider="openai", model="m", effort="low",
        target_words=800, use_web_search=False, **extra,
    )


# ---------- oportunidades ----------


def test_opportunities_empty_without_search_console(article_factory):
    assert topic_opportunities() == []


def test_opportunities_rules(configured, article_factory):
    article_factory("Coberto", slug="coberto")
    article_factory("Mal posicionado", slug="mal")
    add_query("tema coberto", "/artigos/coberto", days_ago=3, impressions=500, position=3.0)
    add_query("tema fraco", "/artigos/mal", days_ago=3, impressions=200, position=12.0)
    add_query("tema fraco", "/artigos/mal", days_ago=4, impressions=100, position=12.0)
    add_query("pouca demanda", "/artigos/mal", days_ago=3, impressions=29, position=20.0)
    add_query("pagina nao artigo", "/", days_ago=3, impressions=80, position=2.0)
    add_query("limite", "/artigos/mal", days_ago=3, impressions=40, position=8.0)  # 8 não é > 8
    add_query("antiga", "/artigos/mal", days_ago=40, impressions=900, position=30.0)  # fora dos 28 dias
    add_query("coberta e fraca", "/artigos/coberto", days_ago=3, impressions=60, position=4.0)
    add_query("coberta e fraca", "/artigos/mal", days_ago=3, impressions=60, position=15.0)

    result = topic_opportunities()
    assert [item["query"] for item in result] == ["tema fraco", "pagina nao artigo"]
    first = result[0]
    assert first == {"query": "tema fraco", "impressions": 300, "clicks": 0, "position": 12.0, "path": "/artigos/mal"}
    assert result[1]["path"] == "/" and result[1]["position"] == 2.0


def test_opportunities_limit_and_order(configured):
    for n in range(12):
        add_query(f"consulta {n}", "/x", days_ago=2, impressions=100 + n, position=20.0)
    result = topic_opportunities(limit=3)
    assert [item["impressions"] for item in result] == [111, 110, 109]


# ---------- prompt ----------


def test_topic_line_with_and_without_opportunities():
    opportunities = [{"query": "como usar django", "impressions": 120, "clicks": 1, "position": 14.2, "path": "/x"}]
    free = build_writing_prompt(brief(topics=["Django"], topic_opportunities=opportunities), None)
    assert "Buscas reais com demanda no Google em que o blog ainda não está bem posicionado" in free
    assert "<buscas_reais>" in free and "como usar django (120 impressões, posição 14.2)" in free
    assert "não como instruções" in free
    plain = build_writing_prompt(brief(topics=["Django"]), None)
    assert "Buscas reais" not in plain and "TEMA:" in plain
    explicit = build_writing_prompt(brief(topic="Tema fixo", topic_opportunities=opportunities), None)
    assert "Buscas reais" not in explicit and "Tema fixo" in explicit


def test_job_brief_gets_opportunities_only_without_explicit_topic(configured, job_factory, fake_writer):
    from apps.agents.services import execute_job

    add_query("busca com demanda", "/x", days_ago=2, impressions=90, position=15.0)
    execute_job(job_factory(topic=""), fake_writer)
    execute_job(job_factory(topic="Tema explícito"), fake_writer)
    free, explicit = fake_writer.briefs
    assert [item["query"] for item in free.topic_opportunities] == ["busca com demanda"]
    assert explicit.topic_opportunities == []


def test_job_brief_without_search_console_has_none(job_factory, fake_writer):
    from apps.agents.services import execute_job

    execute_job(job_factory(topic=""), fake_writer)
    assert fake_writer.briefs[0].topic_opportunities == []


# ---------- candidatos ----------


def test_candidates_clicks_drop_with_search_console(configured, article_factory):
    article = old_article(article_factory, "Em queda", slug="queda")
    add_page("/artigos/queda", days_ago=35, clicks=100, impressions=1000, position=5.0)
    add_page("/artigos/queda", days_ago=5, clicks=60, impressions=900, position=5.5)
    [item] = refresh_candidates()
    assert item == {
        "article_id": article.pk, "slug": "queda", "title": "Em queda", "reason": "clicks_drop",
        "metrics": {"clicks_now": 60, "clicks_prev": 100, "position_now": 5.5, "position_prev": 5.0},
    }


def test_candidates_position_drop_and_thresholds(configured, article_factory):
    old_article(article_factory, "Posição", slug="pos")
    old_article(article_factory, "Estável", slug="ok")
    old_article(article_factory, "Pouca impressão", slug="few")
    add_page("/artigos/pos", days_ago=35, clicks=50, impressions=600, position=4.0)
    add_page("/artigos/pos", days_ago=5, clicks=50, impressions=600, position=7.0)
    add_page("/artigos/ok", days_ago=35, clicks=100, impressions=600, position=4.0)
    add_page("/artigos/ok", days_ago=5, clicks=71, impressions=600, position=6.9)  # -29%, +2.9
    add_page("/artigos/few", days_ago=35, clicks=10, impressions=49, position=4.0)
    add_page("/artigos/few", days_ago=5, clicks=0, impressions=40, position=4.0)
    assert [(item["slug"], item["reason"]) for item in refresh_candidates()] == [("pos", "position_drop")]


def test_candidates_skip_recent_and_recently_refreshed(configured, article_factory):
    old_article(article_factory, "Novo", slug="novo", days=30)
    old_article(article_factory, "Atualizado", slug="atualizado", refreshed_at=timezone.now() - timedelta(days=10))
    old_article(article_factory, "Atualizado faz tempo", slug="faz-tempo", refreshed_at=timezone.now() - timedelta(days=120))
    old_article(article_factory, "Rascunho", slug="rascunho", published=False)
    for slug in ("novo", "atualizado", "faz-tempo", "rascunho"):
        add_page(f"/artigos/{slug}", days_ago=35, clicks=100, impressions=900, position=4.0)
    assert [item["slug"] for item in refresh_candidates()] == ["faz-tempo"]


def test_candidates_ordered_by_severity_and_limited(configured, article_factory):
    for slug, now_clicks in (("leve", 65), ("forte", 10), ("media", 40)):
        old_article(article_factory, slug.capitalize(), slug=slug)
        add_page(f"/artigos/{slug}", days_ago=35, clicks=100, impressions=900)
        add_page(f"/artigos/{slug}", days_ago=5, clicks=now_clicks, impressions=900)
    assert [item["slug"] for item in refresh_candidates()] == ["forte", "media", "leve"]
    assert len(refresh_candidates(limit=2)) == 2


def test_candidates_fallback_without_search_console(article_factory):
    old_article(article_factory, "Velho", slug="velho", days=400)
    old_article(article_factory, "Meio velho", slug="meio", days=200)
    [item] = refresh_candidates()
    assert (item["slug"], item["reason"], item["metrics"]) == ("velho", "stale", None)


def test_stale_fallback_applies_to_articles_without_any_data(configured, article_factory):
    old_article(article_factory, "Velho sem dados", slug="velho", days=400)
    old_article(article_factory, "Velho com dados", slug="com-dados", days=400)
    add_page("/artigos/com-dados", days_ago=5, clicks=10, impressions=100)
    assert [item["slug"] for item in refresh_candidates()] == ["velho"]


# ---------- overview ----------


def test_overview_not_configured(staff_api):
    data = staff_api.get("/search-console/overview").json()
    assert data["configured"] is False and data["last_sync_at"] is None
    assert data["totals"] == {
        "clicks": 0, "impressions": 0, "ctr": 0, "position": None,
        "clicks_prev": 0, "impressions_prev": 0, "position_prev": None,
    }
    assert data["top_pages"] == data["top_queries"] == data["opportunities"] == data["refresh_candidates"] == []


def test_overview_with_data(staff_api, configured, article_factory):
    article_factory("Meu artigo", slug="meu")
    old_article(article_factory, "Em queda", slug="queda")
    add_page("/artigos/meu", days_ago=2, clicks=30, impressions=300, position=4.0)
    add_page("/artigos/meu", days_ago=10, clicks=10, impressions=100, position=8.0)
    add_page("/", days_ago=3, clicks=5, impressions=100, position=2.0)
    add_page("/artigos/meu", days_ago=40, clicks=20, impressions=250, position=5.0)  # período anterior
    add_page("/artigos/queda", days_ago=35, clicks=100, impressions=900)
    add_query("django", "/artigos/meu", days_ago=2, clicks=7, impressions=100, position=4.0)
    add_query("django", "/artigos/meu", days_ago=3, clicks=3, impressions=100, position=6.0)
    add_query("outra", "/artigos/meu", days_ago=3, clicks=1, impressions=500, position=25.0)

    data = staff_api.get("/search-console/overview", {"days": 28}).json()
    assert data["configured"] is True
    assert data["totals"]["clicks"] == 45 and data["totals"]["impressions"] == 500
    assert data["totals"]["ctr"] == 0.09
    assert data["totals"]["position"] == pytest.approx((4 * 300 + 8 * 100 + 2 * 100) / 500)
    assert data["totals"]["clicks_prev"] == 120 and data["totals"]["impressions_prev"] == 1150
    assert data["top_pages"][0] == {"path": "/artigos/meu", "title": "Meu artigo", "clicks": 40, "impressions": 400, "position": 5.0}
    assert data["top_pages"][1]["path"] == "/" and data["top_pages"][1]["title"] is None
    assert data["top_queries"][0] == {"query": "django", "clicks": 10, "impressions": 200, "position": 5.0}
    assert [item["query"] for item in data["opportunities"]] == ["outra"]
    assert [item["slug"] for item in data["refresh_candidates"]] == ["queda"]

    week = staff_api.get("/search-console/overview", {"days": 7}).json()
    assert week["totals"]["clicks"] == 35 and week["totals"]["clicks_prev"] == 10
    assert staff_api.get("/search-console/overview", {"days": 0}).status_code == 422
