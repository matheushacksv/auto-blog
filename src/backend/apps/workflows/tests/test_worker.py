from datetime import timedelta
from io import StringIO

import pytest
from django.conf import settings
from django.core.management import call_command
from django.utils import timezone

from apps.agents.writer import TransientWriterError
from apps.articles.models import Article
from apps.media.models import MediaFile
from apps.workflows.catalog import templates
from apps.workflows.models import WorkflowRun
from apps.workflows.services import (
    cancel_run_service,
    create_run_service,
    create_workflow_service,
    retry_run_service,
    update_workflow_service,
)
from apps.workflows.worker import _save_article, claim_next_step, execute_step, run_workflow_tick

pytestmark = pytest.mark.django_db


def finish(run, limit=15):
    for _ in range(limit):
        run.refresh_from_db()
        if run.status in {"succeeded", "failed"}:
            return run
        assert run_workflow_tick() == 1
    pytest.fail("workflow did not finish")


@pytest.fixture
def complete_workflow(staff, agent_factory, credential_factory, category_factory):
    agent = agent_factory()
    credential_factory(staff, "openai")
    config = templates()[0]["workflow"]
    for step in config["steps"]:
        if step["kind"] in {"research", "draft", "rewrite", "review"}:
            step["agent_id"] = agent.pk
    return create_workflow_service(staff, **config, default_tags=["Blog"], category_id=category_factory().pk)


def test_one_step_per_worker_iteration_and_publish(staff, complete_workflow, fake_step_runner):
    run = create_run_service(staff, complete_workflow.pk, topic="Django")
    call_command("run_agents", once=True, stdout=StringIO())
    run.refresh_from_db()
    assert run.status == "running" and run.current_step == "rascunho"
    assert run.steps.count() == 1
    finish(run)
    assert (run.status, run.outcome, run.current_step) == ("succeeded", "published", None)
    assert (run.input_tokens, run.output_tokens) == (40, 80)
    assert run.article.status == "published" and run.article.published_at
    assert run.article.category == complete_workflow.category
    assert set(run.article.tags.values_list("name", flat=True)) == {"Blog", "django", "ia"}
    media = MediaFile.objects.get()
    assert media.content_type == "image/webp" and run.article.cover_image_url == media.url
    assert run.steps.get(kind="image").output["media_id"] == media.pk
    assert run.steps.get(kind="publish").output["article_id"] == run.article_id
    assert fake_step_runner.requests[1].context["research_notes"] == "Notas de pesquisa."


def test_review_loop_hits_max_visits(staff, complete_workflow, fake_step_runner):
    fake_step_runner.scores = [60, 79]
    fake_step_runner.issues = ["Corrija o FAQ."]
    run = finish(create_run_service(staff, complete_workflow.pk))
    assert run.status == "succeeded" and run.outcome == run.article.status == "review"
    assert list(run.steps.filter(kind="rewrite").values_list("iteration", flat=True)) == [1, 2]
    assert not run.steps.filter(kind="publish").exists()
    assert "limite de tentativas atingido" in run.steps.last().summary.lower()
    assert fake_step_runner.requests[5].context["last_review"]["feedback"] == "Acrescente exemplos."
    assert fake_step_runner.requests[5].context["last_review"]["issues"] == ["Corrija o FAQ."]


def test_rewrite_after_rejection_can_publish(staff, complete_workflow, fake_step_runner):
    fake_step_runner.scores = [79, 80]
    run = finish(create_run_service(staff, complete_workflow.pk))
    assert run.outcome == "published"
    assert run.context["last_review"]["approved"] is True


def test_review_penalizes_slop_and_rejects_below_threshold(staff, complete_workflow, fake_step_runner, monkeypatch):
    original_run = fake_step_runner.run

    def run_with_slop(request):
        result = original_run(request)
        if request.kind in {"draft", "rewrite"}:
            result.output["article"]["content"] += "\n\nNo mundo atual, vamos alavancar."
        return result

    monkeypatch.setattr(fake_step_runner, "run", run_with_slop)
    fake_step_runner.scores = [85]
    run = finish(create_run_service(staff, complete_workflow.pk))

    first_review = run.steps.filter(kind="review").order_by("pk").first()
    assert first_review.output["score"] == 77
    assert first_review.output["approved"] is False
    assert first_review.output["slop"]["llm_score"] == 85
    assert first_review.output["slop"]["penalty"] == 8
    assert {hit["phrase"] for hit in first_review.output["slop"]["hits"]} == {"no mundo atual", "alavancar"}
    assert "Remova clichês de IA:" in first_review.output["issues"][-1]
    assert "no mundo atual (1×)" in first_review.output["issues"][-1]

    rewrite = next(
        request for request in fake_step_runner.requests
        if request.kind == "rewrite" and request.context.get("last_review")
    )
    assert any("Remova clichês de IA:" in issue for issue in rewrite.context["last_review"]["issues"])
    assert not run.steps.filter(kind="publish").exists()
    assert run.outcome == "review"


def test_snapshot_survives_replacing_workflow_steps(staff, workflow_factory, category_factory):
    category = category_factory()
    workflow = workflow_factory(("draft",), category_id=category.pk, default_tags=["Original"])
    run = create_run_service(staff, workflow.pk)
    step = workflow.steps.get()
    update_workflow_service(staff, workflow.pk, category_id=None, default_tags=["Novo"], steps=[
        {"key": "capa", "name": "Capa", "kind": "image", "config": {}, "agent_id": None,
         "instructions": "", "transitions": []},
    ])
    finish(run)
    assert run.workflow_steps[0]["id"] == step.pk
    assert run.status == "succeeded" and run.article.status == "review"
    assert run.article.category == category and run.article.tags.filter(name="Original").exists()


@pytest.mark.parametrize("status", ["published", "review", "draft"])
def test_publish_outcomes(staff, workflow_factory, status):
    workflow = workflow_factory(("draft", "publish"))
    workflow.steps.filter(kind="publish").update(config={"status": status})
    run = finish(create_run_service(staff, workflow.pk))
    assert run.status == "succeeded" and run.outcome == run.article.status == status


def test_end_without_article(staff, workflow_factory):
    run = finish(create_run_service(staff, workflow_factory(("research",)).pk))
    assert run.status == "succeeded" and run.outcome is None and run.article is None


def test_workflow_receives_internal_link_candidates(staff, workflow_factory, article_factory, fake_step_runner):
    article_factory("Artigo publicado")
    article_factory("Rascunho", published=False)
    run = finish(create_run_service(staff, workflow_factory(("draft",)).pk))
    assert run.status == "succeeded"
    assert fake_step_runner.requests[0].internal_links == [
        {"title": "Artigo publicado", "url": "/artigos/artigo-publicado"}
    ]
    assert "internal_links=" not in repr(fake_step_runner.requests[0])


def test_workflow_article_is_seo_normalized_before_saving(staff, workflow_factory):
    run = create_run_service(staff, workflow_factory(("research",)).pk)
    run.context["article"] = {
        "title": "Artigo gerado",
        "excerpt": "Resumo.",
        "meta_description": "a" * 200,
        "content": "# Artigo gerado\n\n## Abertura\n\nTexto.",
        "tags": ["#Django", "django", " IA "],
    }
    _save_article(run, "review")
    assert run.article.meta_description == "a" * 155
    assert run.article.content == "## Abertura\n\nTexto."
    assert list(run.article.tags.values_list("name", flat=True)) == ["django", "ia"]


@pytest.mark.parametrize("kind", ["rewrite", "image", "review", "publish"])
def test_requires_article_before_running_provider(kind, staff, workflow_factory, fake_step_runner):
    run = finish(create_run_service(staff, workflow_factory((kind,)).pk))
    assert run.status == "failed" and run.error_code == "no_article_yet"
    assert not fake_step_runner.requests


def test_missing_image_key_and_manual_retry_preserve_context(staff, workflow_factory, credential_factory):
    run = finish(create_run_service(staff, workflow_factory(("draft", "image")).pk))
    assert run.error_code == "credential_missing" and run.current_step == "image"
    assert run.context["visits"] == {"draft": 1}
    credential_factory(staff, "openai")
    finish(retry_run_service(staff, run.pk))
    run.refresh_from_db()
    assert run.outcome == "review" and run.steps.filter(kind="draft").count() == 1


def test_delayed_retries_stop_after_three_attempts(staff, workflow_factory, fake_step_runner):
    fake_step_runner.errors["draft"] = TransientWriterError("rate limit")
    run = create_run_service(staff, workflow_factory(("research", "draft")).pk)
    assert run_workflow_tick() == 1
    now = timezone.now()
    for n in range(3):
        assert run_workflow_tick(now=now) == 1
        run.refresh_from_db()
        assert run.attempts == n + 1 and run.current_step == "draft"
        if n < 2:
            assert run.status == "pending"
            assert run_workflow_tick(now=now) == 0
            now = run.retry_at
    assert run.status == "failed" and run.steps.filter(kind="draft", iteration=1).count() == 3
    assert run.steps.filter(kind="research").count() == 1


def test_stale_worker_cannot_commit_after_recovery(staff, workflow_factory):
    run = create_run_service(staff, workflow_factory(("research", "draft")).pk)
    assert run_workflow_tick() == 1
    now = timezone.now()
    old_claim = claim_next_step(now)
    assert old_claim[0].pk == run.pk
    assert claim_next_step(now) is None
    recovery_time = now + timedelta(minutes=settings.AGENTS_JOB_STALE_MINUTES + 1)
    assert run_workflow_tick(now=recovery_time) == 1
    execute_step(*old_claim)
    run.refresh_from_db()
    assert run.status == "succeeded" and run.outcome == "review"
    assert list(run.steps.values_list("status", flat=True)) == ["succeeded", "failed", "succeeded"]
    assert Article.objects.count() == 1


def test_cancel_inflight_step_and_retry(staff, workflow_factory):
    run = create_run_service(staff, workflow_factory(("draft",)).pk)
    claim = claim_next_step()
    assert cancel_run_service(staff, run.pk).status == "cancelled"
    execute_step(*claim)
    assert run.steps.get().status == "skipped"
    assert not Article.objects.exists()
    finish(retry_run_service(staff, run.pk))
    assert Article.objects.count() == 1


def test_recurring_workflow_avoids_recent_titles_and_schedules_once(
    workflow_factory, article_factory,
):
    article_factory("Django e outros assuntos")
    workflow = workflow_factory(("research",), topics=["Django", "Python"], cron_expression="0 9 * * *")
    now = workflow.next_run_at + timedelta(days=2)
    assert run_workflow_tick(now=now) == 1
    run = WorkflowRun.objects.get(workflow=workflow)
    assert (run.trigger, run.topic, run.scheduled_for) == ("recurring", "Python", workflow.next_run_at)
    workflow.refresh_from_db()
    assert workflow.next_run_at > now and run_workflow_tick(now=now) == 0


def _start_review(staff, workflow_factory, *, content="Texto sem clichês.", experience=None):
    workflow = workflow_factory(("review",))
    run = create_run_service(staff, workflow.pk, topic="Django")
    run.context = {
        "visits": {},
        "article": {
            "title": "Artigo em revisão",
            "excerpt": "Resumo.",
            "meta_description": "Descrição.",
            "content": content,
            "tags": ["Django"],
        },
        "experience": experience or [],
    }
    run.save()
    return run


def test_review_combines_penalties_and_applies_zero_floor(
    staff, workflow_factory, fake_step_runner, monkeypatch,
):
    run = _start_review(
        staff,
        workflow_factory,
        content="No mundo atual, vamos alavancar.",
        experience=[{"company": "Empresa", "highlight": "+20%"}],
    )
    claims = [f"Afirmação {index}" for index in range(6)]
    original_run = fake_step_runner.run

    def run_with_claims(request):
        result = original_run(request)
        if request.kind == "review":
            result.output.update(unsupported_claims=claims, experience_used=False)
        return result

    monkeypatch.setattr(fake_step_runner, "run", run_with_claims)
    monkeypatch.setattr(
        "apps.workflows.worker.find_duplicate_article",
        lambda article, exclude_ids: {"title": "Artigo repetido", "slug": "artigo-repetido", "similarity": 0.99},
    )
    fake_step_runner.scores = [20]

    assert run_workflow_tick() == 1
    review = run.steps.get(kind="review").output
    assert review["score"] == 0
    assert review["approved"] is False
    assert review["slop"]["llm_score"] == 20
    assert review["penalties"] == {"slop": 8, "fact_check": 25, "experience": 10, "duplicate": 15, "competitors": 0}
    assert review["fact_check"] == {"unsupported_claims": claims}
    assert review["duplicate_of"] == {"title": "Artigo repetido", "slug": "artigo-repetido"}
    assert any("Afirmações sem fonte:" in issue for issue in review["issues"])
    assert "Use ao menos um case ou dado real da base de conhecimento" in review["issues"]
    assert "Tema muito parecido com: Artigo repetido (/artigos/artigo-repetido)" in review["issues"]


def test_review_recalculates_approved_after_fact_penalty(staff, workflow_factory, fake_step_runner, monkeypatch):
    run = _start_review(staff, workflow_factory)
    original_run = fake_step_runner.run

    def run_with_approval(request):
        result = original_run(request)
        if request.kind == "review":
            result.output.update(approved=True, unsupported_claims=["Número sem origem", "Data sem origem"])
        return result

    monkeypatch.setattr(fake_step_runner, "run", run_with_approval)
    monkeypatch.setattr("apps.workflows.worker.find_duplicate_article", lambda *args, **kwargs: None)
    fake_step_runner.scores = [85]

    assert run_workflow_tick() == 1
    review = run.steps.get(kind="review").output
    assert review["score"] == 75
    assert review["approved"] is False
    run.refresh_from_db()
    assert run.context["last_review"]["score"] == 75
    assert run.context["last_review"]["approved"] is False


def test_review_applies_real_duplicate_penalty(staff, workflow_factory, article_factory, fake_embedder, fake_step_runner):
    from conftest import embedding

    article_factory("Artigo já publicado", slug="artigo-ja-publicado", embedding=embedding(1, 0))
    run = _start_review(staff, workflow_factory)
    fake_step_runner.scores = [90]

    assert run_workflow_tick() == 1
    review = run.steps.get(kind="review").output
    assert review["score"] == 75
    assert review["penalties"]["duplicate"] == 15
    assert review["duplicate_of"] == {"title": "Artigo já publicado", "slug": "artigo-ja-publicado"}


def test_draft_and_rewrite_receive_experience_material(
    staff, workflow_factory, testimonial_factory, fake_step_runner,
):
    testimonial_factory("Cliente", company="Empresa Django", title="Django em produção")
    run = finish(create_run_service(staff, workflow_factory(("draft", "rewrite")).pk, topic="Django"))

    assert run.status == "succeeded"
    assert [request.kind for request in fake_step_runner.requests] == ["draft", "rewrite"]
    for request in fake_step_runner.requests:
        assert request.experience[0]["company"] == "Empresa Django"
        assert request.context["experience"] == request.experience


def test_ai_wide_horizontal_flowchart_becomes_vertical_before_review(staff, complete_workflow, fake_step_runner, monkeypatch):
    original_run = fake_step_runner.run
    nodes = "\n".join(f"  N{i}[Etapa {i}] --> N{i + 1}[Etapa {i + 1}]" for i in range(5))

    def run_with_flowchart(request):
        result = original_run(request)
        if request.kind == "draft":
            result.output["article"]["content"] += f"\n\n```mermaid\nflowchart LR\n{nodes}\n```\n\nResumo do fluxo."
        return result

    monkeypatch.setattr(fake_step_runner, "run", run_with_flowchart)
    run = finish(create_run_service(staff, complete_workflow.pk))
    draft = run.steps.filter(kind="draft").order_by("pk").first()
    assert "flowchart TD" in draft.output["article"]["content"]
    assert "flowchart LR" not in draft.output["article"]["content"]


def test_review_competitor_penalty_and_live_mentions(staff, staff_api, workflow_factory, fake_step_runner):
    from apps.agents.models import SourceRule

    SourceRule.objects.create(name="Rival", domains=["rival.com"])
    run = _start_review(staff, workflow_factory, content="Rival e https://blog.rival.com/teste")
    fake_step_runner.scores = [100]
    assert run_workflow_tick() == 1
    review = run.steps.get(kind="review").output
    assert review["penalties"]["competitors"] == 30
    assert review["score"] == 70 and review["approved"] is False
    assert review["competitors"] == [{"name": "Rival", "count": 2}]
    assert "Remova menções e links a concorrentes: Rival (2×)" in review["issues"]
    path = f"/workflow-runs/{run.pk}"
    assert staff_api.get(path).json()["competitor_mentions"] == review["competitors"]
    run.refresh_from_db()
    run.context["article"]["content"] = "Texto atualizado."
    run.save(update_fields=["context"])
    assert staff_api.get(path).json()["competitor_mentions"] == []


def test_research_and_published_sources(staff, complete_workflow, fake_step_runner, monkeypatch):
    from apps.agents.models import SourceRule

    rule = SourceRule.objects.create(name="Rival", domains=["rival.com"])
    original = fake_step_runner.run

    def with_sources(request):
        result = original(request)
        if request.kind == "research":
            result.output["sources"] = ["https://sub.rival.com", "https://outro.com", "https://estudo.org"]
        return result

    monkeypatch.setattr(fake_step_runner, "run", with_sources)
    run = create_run_service(staff, complete_workflow.pk, topic="Django")
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.context["sources"] == run.steps.get(kind="research").output["sources"] == [
        "https://outro.com", "https://estudo.org",
    ]
    rule.domains.append("outro.com")
    rule.save()
    finish(run)
    assert run.article.sources == run.context["sources"] == ["https://estudo.org"]
