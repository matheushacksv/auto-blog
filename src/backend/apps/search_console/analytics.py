"""Leituras sobre os dados sincronizados: oportunidades de tema, artigos em queda e visão geral."""

from collections import defaultdict
from datetime import date, timedelta

from django.db.models import ExpressionWrapper, F, FloatField, Sum
from django.utils import timezone

from apps.articles.models import Article
from apps.search_console.models import PagePerformance, QueryPerformance
from apps.search_console.services import is_configured

WINDOW_DAYS = 28
MIN_OPPORTUNITY_IMPRESSIONS = 30
OPPORTUNITY_MIN_POSITION = 8  # só entra quem está pior que isto
COVERED_POSITION = 5
REFRESH_MIN_AGE = timedelta(days=45)
REFRESH_COOLDOWN = timedelta(days=90)
STALE_AFTER = timedelta(days=365)
CLICKS_DROP = 0.30
POSITION_DROP = 3
MIN_PREV_IMPRESSIONS = 50
ARTICLE_PREFIX = "/artigos/"

_WEIGHTED = ExpressionWrapper(F("position") * F("impressions"), output_field=FloatField())


def article_path(slug: str) -> str:
    return f"{ARTICLE_PREFIX}{slug}"


def _published_articles():
    return Article.objects.filter(status=Article.Status.PUBLISHED, published_at__lte=timezone.now())


def _window(today: date, days: int, back: int = 0) -> tuple[date, date]:
    """(exclusivo, inclusivo]: `back` períodos antes de hoje."""
    end = today - timedelta(days=days * back)
    return end - timedelta(days=days), end


def _plain(rows) -> list[dict]:
    """O ORM não deixa anotar `clicks` sobre o campo `clicks`: aqui os totais voltam com o nome natural."""
    return [
        {**{key: value for key, value in row.items() if not key.startswith("sum_")},
         "clicks": row["sum_clicks"], "impressions": row["sum_impressions"]}
        for row in rows
    ]


def _position(weighted: float | None, impressions: int | None) -> float | None:
    return round(weighted / impressions, 2) if impressions else None


# ---------- Oportunidades (item 6) ----------


def topic_opportunities(limit: int = 10, today: date | None = None) -> list[dict]:
    if not is_configured():
        return []
    today = today or timezone.localdate()
    low, high = _window(today, WINDOW_DAYS)
    rows = _plain(
        QueryPerformance.objects.filter(date__gt=low, date__lte=high)
        .values("query", "path")
        .annotate(sum_clicks=Sum("clicks"), sum_impressions=Sum("impressions"), weighted=Sum(_WEIGHTED))
    )
    article_paths = {article_path(slug) for slug in _published_articles().values_list("slug", flat=True)}
    by_query = defaultdict(list)
    for row in rows:
        if row["impressions"]:
            by_query[row["query"]].append({**row, "position": row["weighted"] / row["impressions"]})

    found = []
    for query, items in by_query.items():
        impressions = sum(item["impressions"] for item in items)
        if impressions < MIN_OPPORTUNITY_IMPRESSIONS:
            continue
        if any(item["path"] in article_paths and item["position"] <= COVERED_POSITION for item in items):
            continue
        best = min(items, key=lambda item: item["position"])
        if best["position"] > OPPORTUNITY_MIN_POSITION or best["path"] not in article_paths:
            found.append({
                "query": query, "impressions": impressions, "clicks": sum(item["clicks"] for item in items),
                "position": round(best["position"], 2), "path": best["path"],
            })
    found.sort(key=lambda item: (-item["impressions"], item["query"]))
    return found[:limit]


# ---------- Artigos em queda (item 7) ----------


def _page_metrics(paths, today: date) -> dict[str, dict]:
    """Cliques e posição média de cada página nos últimos 28 dias e nos 28 anteriores."""
    result = {path: {"now": None, "prev": None} for path in paths}
    for back, name in ((0, "now"), (1, "prev")):
        low, high = _window(today, WINDOW_DAYS, back)
        rows = _plain(
            PagePerformance.objects.filter(path__in=paths, date__gt=low, date__lte=high)
            .values("path")
            .annotate(sum_clicks=Sum("clicks"), sum_impressions=Sum("impressions"), weighted=Sum(_WEIGHTED))
        )
        for row in rows:
            result[row["path"]][name] = row
    return result


def page_metrics(path: str, today: date | None = None) -> dict | None:
    """`{clicks_now, clicks_prev, position_now, position_prev}`, ou None sem dados do Search Console."""
    metrics = _page_metrics([path], today or timezone.localdate())[path]
    return _format_metrics(metrics) if metrics["now"] or metrics["prev"] else None


def page_reason(path: str, today: date | None = None) -> str | None:
    """Por que a página pede atualização (`clicks_drop`/`position_drop`), ou None se não caiu."""
    raw = _page_metrics([path], today or timezone.localdate())[path]
    found = _reason(raw) if raw["now"] or raw["prev"] else None
    return found[0] if found else None


def _format_metrics(metrics: dict) -> dict:
    now, prev = metrics["now"], metrics["prev"]
    return {
        "clicks_now": now["clicks"] if now else 0,
        "clicks_prev": prev["clicks"] if prev else 0,
        "position_now": _position(now["weighted"], now["impressions"]) if now else None,
        "position_prev": _position(prev["weighted"], prev["impressions"]) if prev else None,
    }


def _reason(metrics: dict) -> tuple[str, float] | None:
    """(motivo, gravidade) quando a página caiu o bastante para pedir uma atualização."""
    now, prev = metrics["now"], metrics["prev"]
    if prev and prev["impressions"] >= MIN_PREV_IMPRESSIONS and prev["clicks"] > 0:
        clicks_now = now["clicks"] if now else 0
        drop = (prev["clicks"] - clicks_now) / prev["clicks"]
        if drop >= CLICKS_DROP:
            return "clicks_drop", drop
    if now and prev and now["impressions"] and prev["impressions"]:
        worse = now["weighted"] / now["impressions"] - prev["weighted"] / prev["impressions"]
        if worse >= POSITION_DROP:
            return "position_drop", worse
    return None


def refresh_candidates(limit: int = 5, exclude_article_ids=(), today: date | None = None) -> list[dict]:
    now = timezone.now()
    today = today or timezone.localdate(now)
    articles = list(
        _published_articles()
        .filter(published_at__lte=now - REFRESH_MIN_AGE)
        .exclude(refreshed_at__gt=now - REFRESH_COOLDOWN)
        .exclude(pk__in=list(exclude_article_ids))
    )
    metrics = _page_metrics([article_path(article.slug) for article in articles], today) if articles else {}
    ranked = []
    for article in articles:
        raw = metrics[article_path(article.slug)]
        entry = {"article_id": article.pk, "slug": article.slug, "title": article.title}
        if raw["now"] or raw["prev"]:
            found = _reason(raw)
            if found is not None:
                reason, severity = found
                priority = 0 if reason == "clicks_drop" else 1
                ranked.append(((priority, -severity), {**entry, "reason": reason, "metrics": _format_metrics(raw)}))
        elif article.published_at <= now - STALE_AFTER:
            ranked.append(((2, article.published_at.timestamp()), {**entry, "reason": "stale", "metrics": None}))
    ranked.sort(key=lambda item: item[0])
    return [item for _, item in ranked[:limit]]


def top_queries_for_page(path: str, limit: int = 10, today: date | None = None) -> list[dict]:
    low, high = _window(today or timezone.localdate(), WINDOW_DAYS)
    rows = _plain(
        QueryPerformance.objects.filter(path=path, date__gt=low, date__lte=high)
        .values("query")
        .annotate(sum_clicks=Sum("clicks"), sum_impressions=Sum("impressions"), weighted=Sum(_WEIGHTED))
        .order_by("-sum_impressions", "query")[:limit]
    )
    return [
        {
            "query": row["query"], "clicks": row["clicks"], "impressions": row["impressions"],
            "position": _position(row["weighted"], row["impressions"]),
        }
        for row in rows
    ]


# ---------- Visão geral ----------


def _totals(low: date, high: date) -> dict:
    data = PagePerformance.objects.filter(date__gt=low, date__lte=high).aggregate(
        sum_clicks=Sum("clicks"), sum_impressions=Sum("impressions"), weighted=Sum(_WEIGHTED),
    )
    clicks, impressions = data["sum_clicks"] or 0, data["sum_impressions"] or 0
    return {
        "clicks": clicks, "impressions": impressions,
        "ctr": round(clicks / impressions, 4) if impressions else 0,
        "position": _position(data["weighted"], impressions),
    }


def overview(days: int = 28, top: int = 10, today: date | None = None) -> dict:
    from apps.search_console.models import SearchConsoleConfig

    config = SearchConsoleConfig.objects.filter(pk=1).first()
    configured = bool(config and config.is_configured())
    empty = {"clicks": 0, "impressions": 0, "ctr": 0, "position": None}
    result = {
        "configured": configured, "last_sync_at": config.last_sync_at if config else None,
        "totals": {**empty, "clicks_prev": 0, "impressions_prev": 0, "position_prev": None},
        "top_pages": [], "top_queries": [], "opportunities": [], "refresh_candidates": [],
    }
    if not configured:
        return result
    today = today or timezone.localdate()
    low, high = _window(today, days)
    prev = _totals(*_window(today, days, 1))
    result["totals"] = {
        **_totals(low, high),
        "clicks_prev": prev["clicks"], "impressions_prev": prev["impressions"], "position_prev": prev["position"],
    }
    pages = _plain(
        PagePerformance.objects.filter(date__gt=low, date__lte=high)
        .values("path").annotate(sum_clicks=Sum("clicks"), sum_impressions=Sum("impressions"), weighted=Sum(_WEIGHTED))
        .order_by("-sum_clicks", "-sum_impressions", "path")[:top]
    )
    titles = dict(
        _published_articles().filter(slug__in=[row["path"].removeprefix(ARTICLE_PREFIX) for row in pages])
        .values_list("slug", "title")
    )
    result["top_pages"] = [
        {
            "path": row["path"],
            "title": titles.get(row["path"].removeprefix(ARTICLE_PREFIX)) if row["path"].startswith(ARTICLE_PREFIX) else None,
            "clicks": row["clicks"], "impressions": row["impressions"],
            "position": _position(row["weighted"], row["impressions"]),
        }
        for row in pages
    ]
    queries = _plain(
        QueryPerformance.objects.filter(date__gt=low, date__lte=high)
        .values("query").annotate(sum_clicks=Sum("clicks"), sum_impressions=Sum("impressions"), weighted=Sum(_WEIGHTED))
        .order_by("-sum_clicks", "-sum_impressions", "query")[:top]
    )
    result["top_queries"] = [
        {
            "query": row["query"], "clicks": row["clicks"], "impressions": row["impressions"],
            "position": _position(row["weighted"], row["impressions"]),
        }
        for row in queries
    ]
    result["opportunities"] = topic_opportunities(today=today)
    result["refresh_candidates"] = refresh_candidates(today=today)
    return result
