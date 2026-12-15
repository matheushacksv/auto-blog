from datetime import timedelta

import pytest
from django.utils import timezone

from apps.agents.writer import WritingBrief
from apps.articles.models import Article
from apps.notifications.models import Notification
from apps.search_console.tests.conftest import add_page, add_query
from apps.workflows import catalog
from apps.workflows.models import WorkflowRun
from apps.workflows.refresh import build_refresh_prompt
from apps.workflows.services import create_run_service, create_workflow_service
from apps.workflows.worker import run_workflow_tick

pytestmark = pytest.mark.django_db


def refresh_workflow(staff, agent, *, status=None, kinds=("research", "draft", "publish"), **extra):
    needs_agent = {"research", "draft", "rewrite", "review"}
    steps = [
        {
            "key": kind, "name": kind.capitalize(), "kind": kind, "agent_id": agent.pk if kind in needs_agent else None,
            "instructions": "", "config": {"status": status} if kind == "publish" and status else {}, "transitions": [],
        }
        for kind in kinds
    ]
    return create_workflow_service(staff, name="Atualizar", mode="refresh", steps=steps, **extra)


@pytest.fixture
def falling(article_factory, configured):
    """Artigo publicado há 100 dias cujos cliques caíram 60%."""
    article = article_factory(
        "Guia de Django", slug="guia", content="Texto antigo.", excerpt="Resumo antigo.",
        published_at=timezone.now() - timedelta(days=100),
    )
    add_page("/artigos/guia", days_ago=35, clicks=100, impressions=1000, position=5.0)
    add_page("/artigos/guia", days_ago=5, clicks=40, impressions=900, position=5.0)
    for n in range(12):
        add_query(f"consulta {n}", "/artigos/guia", days_ago=3, clicks=n, impressions=100 + n, position=9.0)
    return article


def run_all():
    while run_workflow_tick():
        pass


def test_run_starts_with_current_article_and_refresh_context(staff, agent_factory, falling, fake_step_runner):
    article = falling
    article.tags.set([])
    run = create_run_service(staff, refresh_workflow(staff, agent_factory()).pk)
    assert run.target_article_id == article.pk and run.topic == "Guia de Django"
    assert run.context["article"] == {
        "title": "Guia de Django", "excerpt": "Resumo antigo.", "meta_description": "", "content": "Texto antigo.", "tags": [],
    }
    refresh = run.context["refresh"]
    assert refresh["reason"] == "clicks_drop"
    assert refresh["metrics"] == {"clicks_now": 40, "clicks_prev": 100, "position_now": 5.0, "position_prev": 5.0}
    assert len(refresh["queries"]) == 10 and refresh["queries"][0]["query"] == "consulta 11"
    assert set(refresh["queries"][0]) == {"query", "clicks", "impressions", "position"}
    run_all()
    draft_request = next(item for item in fake_step_runner.requests if item.kind == "draft")
    assert draft_request.context["refresh"]["reason"] == "clicks_drop"
    assert draft_request.topic_opportunities == []  # o tema já é o artigo


def test_publish_updates_the_same_article(staff, agent_factory, falling):
    before = Article.objects.get(pk=falling.pk)
    run = create_run_service(staff, refresh_workflow(staff, agent_factory()).pk)
    run_all()
    run.refresh_from_db()
    article = Article.objects.get(pk=falling.pk)
    assert Article.objects.count() == 1
    assert article.slug == "guia" and article.published_at == before.published_at
    assert article.status == "published" and article.refreshed_at is not None
    assert article.versions.get().source == "refresh"
    assert article.title == "Artigo gerado" and "texto" in article.content
    assert set(article.tags.values_list("name", flat=True)) == {"ia", "django"}
    assert (run.status, run.outcome, run.article_id, run.target_article_id) == ("succeeded", "published", article.pk, article.pk)
    previous = run.context["previous_article"]
    assert previous["title"] == "Guia de Django" and previous["content"] == "Texto antigo."
    publish = run.steps.get(kind="publish")
    assert publish.output == {"article_id": article.pk, "slug": "guia", "status": "published", "refreshed": True}
    assert not run.context.get("pending_refresh")


def test_refreshed_article_leaves_the_candidate_list(staff, agent_factory, falling):
    workflow = refresh_workflow(staff, agent_factory())
    create_run_service(staff, workflow.pk)
    run_all()
    second = create_run_service(staff, workflow.pk)
    assert second.outcome == "nothing_to_refresh"


def test_nothing_to_refresh_finishes_without_calling_ai(staff, agent_factory, fake_step_runner):
    run = create_run_service(staff, refresh_workflow(staff, agent_factory()).pk)
    assert (run.status, run.outcome, run.current_step, run.target_article_id) == ("succeeded", "nothing_to_refresh", None, None)
    assert run.finished_at is not None
    assert run_workflow_tick() == 0
    assert fake_step_runner.requests == [] and not run.steps.exists()


def test_candidate_with_active_run_is_skipped(staff, agent_factory, falling, article_factory):
    other = article_factory("Outro", slug="outro", published_at=timezone.now() - timedelta(days=100))
    add_page("/artigos/outro", days_ago=35, clicks=100, impressions=1000)
    add_page("/artigos/outro", days_ago=5, clicks=70, impressions=900)
    workflow = refresh_workflow(staff, agent_factory())
    first = create_run_service(staff, workflow.pk)
    second = create_run_service(staff, workflow.pk)
    third = create_run_service(staff, workflow.pk)
    assert first.target_article_id == falling.pk and second.target_article_id == other.pk
    assert third.outcome == "nothing_to_refresh"


def test_article_id_forces_the_target(staff, agent_factory, falling, article_factory):
    chosen = article_factory("Escolhido", slug="escolhido")
    workflow = refresh_workflow(staff, agent_factory())
    run = create_run_service(staff, workflow.pk, article_id=chosen.pk)
    assert run.target_article_id == chosen.pk
    assert run.context["refresh"]["reason"] == "manual" and run.context["refresh"]["metrics"] is None
    assert run.context["article"]["title"] == "Escolhido"


def test_article_id_http_rules(staff_api, staff, agent_factory, falling, article_factory):
    workflow = refresh_workflow(staff, agent_factory())
    draft = article_factory("Rascunho", slug="rascunho", published=False)
    for article_id in (draft.pk, 99999):
        response = staff_api.post(f"/workflows/{workflow.pk}/runs", {"article_id": article_id})
        assert response.status_code == 422 and response.json()["code"] == "article_not_refreshable"
    ok = staff_api.post(f"/workflows/{workflow.pk}/runs", {"article_id": falling.pk})
    assert ok.status_code == 201, ok.content
    body = ok.json()
    assert body["target_article"]["slug"] == "guia" and body["refresh_reason"] == "clicks_drop"
    assert body["refresh"]["reason"] == "clicks_drop" and body["pending_refresh"] is False
    plain = create_workflow_service(
        staff, name="Novo", steps=[{
            "key": "rascunho", "name": "R", "kind": "draft", "agent_id": agent_factory().pk,
            "instructions": "", "config": {}, "transitions": [],
        }],
    )
    response = staff_api.post(f"/workflows/{plain.pk}/runs", {"article_id": falling.pk})
    assert response.status_code == 422 and response.json()["code"] == "article_not_refreshable"


def test_nothing_to_refresh_over_http(staff_api, staff, agent_factory):
    workflow = refresh_workflow(staff, agent_factory())
    body = staff_api.post(f"/workflows/{workflow.pk}/runs", {}).json()
    assert body["status"] == "succeeded" and body["outcome"] == "nothing_to_refresh"
    assert staff_api.get(f"/workflow-runs/{body['id']}").json()["outcome"] == "nothing_to_refresh"


def test_unpublished_status_leaves_the_article_and_queues_the_update(staff_api, staff, agent_factory, falling):
    workflow = refresh_workflow(staff, agent_factory(), status="review")
    run = create_run_service(staff, workflow.pk)
    run_all()
    run.refresh_from_db()
    article = Article.objects.get(pk=falling.pk)
    assert article.title == "Guia de Django" and article.refreshed_at is None and article.status == "published"
    assert (run.status, run.outcome, run.article_id) == ("succeeded", "review", None)
    assert run.context["pending_refresh"] is True and run.context["article"]["title"] == "Artigo gerado"
    assert Article.objects.count() == 1

    queue = staff_api.get("/review-queue").json()
    [pending] = queue["pending_refreshes"]
    assert pending["run_id"] == run.pk and pending["target_article"]["slug"] == "guia"
    assert pending["reason"] == "clicks_drop" and pending["article"]["title"] == "Artigo gerado"
    assert queue["counts"] == {"waiting_runs": 0, "review_articles": 0, "pending_refreshes": 1, "total": 1}
    assert staff_api.get("/review-queue/count").json()["total"] == 1

    notice = Notification.objects.get(dedupe_key=f"refresh:{run.pk}")
    assert notice.kind == "refresh_pending" and notice.level == "info" and not notice.resolved_at
    applied = staff_api.post(f"/workflow-runs/{run.pk}/apply-refresh")
    assert applied.status_code == 200, applied.content
    notice.refresh_from_db()
    assert notice.resolved_at
    assert article.versions.get().source == "refresh"
    article.refresh_from_db()
    assert article.title == "Artigo gerado" and article.refreshed_at is not None and article.slug == "guia"
    assert applied.json()["outcome"] == "published" and applied.json()["previous_article"]["title"] == "Guia de Django"
    assert staff_api.get("/review-queue/count").json()["total"] == 0
    assert staff_api.post(f"/workflow-runs/{run.pk}/apply-refresh").json()["code"] == "run_not_pending_refresh"


def test_discard_pending_refresh(staff_api, staff, agent_factory, falling):
    run = create_run_service(staff, refresh_workflow(staff, agent_factory(), status="draft").pk)
    run_all()
    assert staff_api.get("/review-queue/count").json()["pending_refreshes"] == 1
    assert staff_api.post(f"/workflow-runs/{run.pk}/discard-refresh").status_code == 200
    assert Notification.objects.get(dedupe_key=f"refresh:{run.pk}").resolved_at
    assert not falling.versions.exists()
    assert staff_api.get("/review-queue/count").json()["total"] == 0
    assert Article.objects.get(pk=falling.pk).title == "Guia de Django"


def test_low_review_ends_pending_instead_of_creating_a_new_article(staff, agent_factory, falling, fake_step_runner):
    fake_step_runner.scores = [10]
    workflow = refresh_workflow(staff, agent_factory(), kinds=("draft", "review"))
    run = create_run_service(staff, workflow.pk)
    run_all()
    run.refresh_from_db()
    assert Article.objects.count() == 1
    assert run.outcome == "review" and run.context["pending_refresh"] is True


def test_template_and_prompt(staff_api, staff, agent_factory):
    template = next(item for item in catalog.templates() if item["key"] == "atualizar-artigos-em-queda")
    flow = template["workflow"]
    assert flow["mode"] == "refresh" and flow["cron_expression"] == "0 6 * * 1"
    assert [step["kind"] for step in flow["steps"]] == ["research", "draft", "review", "rewrite", "publish"]
    assert flow["steps"][2]["config"]["threshold"] == 80
    assert flow["steps"][3]["config"]["max_visits"] == 2 and flow["steps"][3]["transitions"][0]["goto"] == "revisao"
    agent = agent_factory()
    steps = [{**step, "agent_id": agent.pk if step["kind"] != "publish" else None} for step in flow["steps"]]
    response = staff_api.post("/workflows", {**flow, "steps": steps})
    assert response.status_code == 201, response.content
    saved = response.json()
    assert saved["mode"] == "refresh" and saved["next_run_at"] is not None
    assert next(item for item in staff_api.get("/workflows/templates").json() if item["key"] == template["key"])["workflow"]["mode"] == "refresh"


def test_refresh_prompt_has_article_reason_queries_and_rules():
    brief = WritingBrief(
        agent_name="A", instructions="x", language="pt-BR", provider="openai", model="m", effort="low",
        target_words=900, use_web_search=False,
    )
    context = {
        "article": {"title": "Guia", "content": "Corpo"}, "research_notes": "notas novas",
        "refresh": {
            "reason": "clicks_drop", "metrics": {"clicks_now": 4, "clicks_prev": 10},
            "queries": [{"query": "como usar", "clicks": 1, "impressions": 90, "position": 9.0}],
        },
    }
    prompt = build_refresh_prompt(brief, context)
    for expected in ("<artigo_atual>", "Corpo", "cliques vindos do Google caíram", "<consultas>", "como usar",
                     "<desempenho>", "<pesquisa>", "notas novas", "não troque o assunto", "URL", "atualize dados"):
        assert expected in prompt


def test_public_article_exposes_refreshed_at(api, article_factory):
    stamp = timezone.now() - timedelta(days=1)
    article_factory("Publicado", slug="publicado", refreshed_at=stamp)
    article_factory("Sem refresh", slug="sem")
    body = api.get("/articles/publicado").json()
    assert body["refreshed_at"] is not None
    assert api.get("/articles/sem").json()["refreshed_at"] is None
    assert "refreshed_at" in api.get("/articles").json()["items"][0]


def test_workflow_run_outcome_and_mode_fields_exist():
    assert WorkflowRun.Outcome.NOTHING_TO_REFRESH.value == "nothing_to_refresh"
