from datetime import timedelta
from itertools import count

import pytest
from django.utils import timezone

from apps.articles.models import Article
from apps.workflows.models import WorkflowRun
from apps.workflows.services import create_run_service, create_workflow_service
from apps.workflows.worker import run_workflow_tick

pytestmark = pytest.mark.django_db

_seq = count(1)


def make_step(key, kind, *, agent=None, config=None, transitions=None, name=None):
    return {
        "key": key, "name": name or key.capitalize(), "kind": kind,
        "agent_id": agent.pk if agent else None, "instructions": "",
        "config": config or {}, "transitions": transitions or [],
    }


def make_workflow(staff, steps):
    return create_workflow_service(staff, name=f"Fila revisão {next(_seq)}", steps=steps)


def test_review_queue_is_empty_by_default(staff_api):
    response = staff_api.get("/review-queue")
    assert response.status_code == 200
    assert response.json() == {
        "waiting_runs": [],
        "review_articles": [],
        "pending_refreshes": [],
        "counts": {"waiting_runs": 0, "review_articles": 0, "pending_refreshes": 0, "total": 0},
    }
    count = staff_api.get("/review-queue/count")
    assert count.status_code == 200
    assert count.json() == {"waiting_runs": 0, "review_articles": 0, "pending_refreshes": 0, "total": 0}


def test_review_queue_lists_waiting_runs_and_review_articles(staff_api, staff, agent_factory, article_factory, fake_step_runner):
    agent = agent_factory()
    fake_step_runner.scores = [85]
    fake_step_runner.issues = ["Melhorar SEO"]
    workflow = make_workflow(staff, [
        make_step("rascunho", "draft", agent=agent),
        make_step("revisao", "review", agent=agent, config={"threshold": 80}, transitions=[
            {"when": {"var": "score", "op": ">=", "value": 80}, "goto": "aprovacao"},
            {"when": None, "goto": "end"},
        ]),
        make_step("aprovacao", "approval", name="Aprovação manual", config={"timeout_hours": 48}, transitions=[
            {"when": {"var": "approved", "op": "==", "value": True}, "goto": "publicar"},
            {"when": None, "goto": "end"},
        ]),
        make_step("publicar", "publish", config={"status": "published"}),
    ])
    run = create_run_service(staff, workflow.pk, topic="Django")
    for _ in range(3):
        assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.status == "waiting"

    now = timezone.now()
    older = article_factory(
        "Revisado pelo fluxo", published=False, status="review", origin="ai", agent=agent,
        excerpt="Resumo do fluxo", content="um dois tres",
    )
    linked_run = WorkflowRun.objects.create(
        workflow=workflow, scheduled_for=now, status="succeeded", outcome="review", article=older,
        workflow_steps=[], workflow_defaults={"category_id": None, "default_tags": []},
        context={"last_review": {
            "score": 72, "issues": ["Faltou FAQ"], "llm_score": 97,
            "penalties": {"slop": 0, "fact_check": 25}, "unsupported_claims": ["Dado X"],
        }, "visits": {}},
    )
    newer = article_factory(
        "Avulso", published=False, status="review", origin="human",
        excerpt="Resumo avulso", content="texto avulso",
    )
    Article.objects.filter(pk=older.pk).update(created_at=now - timedelta(hours=2))
    Article.objects.filter(pk=newer.pk).update(created_at=now - timedelta(hours=1))

    response = staff_api.get("/review-queue")
    assert response.status_code == 200
    data = response.json()
    assert data["counts"] == {"waiting_runs": 1, "review_articles": 2, "pending_refreshes": 0, "total": 3}

    waiting = data["waiting_runs"][0]
    assert waiting["run_id"] == run.id
    assert waiting["workflow"] == {"id": workflow.id, "name": workflow.name}
    assert waiting["step"] == {"key": "aprovacao", "name": "Aprovação manual"}
    assert waiting["article"] == {
        "title": "Artigo gerado",
        "excerpt": "Resumo gerado.",
        "word_count": len(run.context["article"]["content"].split()),
    }
    assert waiting["last_review"]["score"] == 85 and waiting["last_review"]["issues"] == ["Melhorar SEO"]
    assert waiting["last_review"]["llm_score"] == 85 and waiting["last_review"]["unsupported_claims"] == []
    assert waiting["waiting_since"]
    assert waiting["waiting_until"] and waiting["waiting_until"] > waiting["waiting_since"]

    articles = data["review_articles"]
    assert [item["id"] for item in articles] == [older.pk, newer.pk]
    first, second = articles
    assert first["slug"] == older.slug and first["title"] == "Revisado pelo fluxo"
    assert first["excerpt"] == "Resumo do fluxo" and first["origin"] == "ai"
    assert first["agent"] == {"id": agent.id, "name": agent.name}
    assert first["workflow_run_id"] == linked_run.id
    assert first["last_review"] == {
        "score": 72, "issues": ["Faltou FAQ"], "llm_score": 97,
        "penalties": {"fact_check": 25}, "unsupported_claims": ["Dado X"],
    }
    assert first["updated_at"]
    assert second["slug"] == newer.slug and second["excerpt"] == "Resumo avulso"
    assert second["origin"] == "human" and second["agent"] is None
    assert second["workflow_run_id"] is None and second["last_review"] is None

    count = staff_api.get("/review-queue/count")
    assert count.json() == {"waiting_runs": 1, "review_articles": 2, "pending_refreshes": 0, "total": 3}

    rejected = staff_api.post(f"/workflows/runs/{run.id}/approval", {"action": "reject"})
    assert rejected.status_code == 200, rejected.content
    assert staff_api.get("/review-queue/count").json() == {
        "waiting_runs": 0, "review_articles": 2, "pending_refreshes": 0, "total": 2,
    }


def test_approval_http_errors_and_article_edit(staff_api, staff, agent_factory):
    agent = agent_factory()
    workflow = make_workflow(staff, [
        make_step("rascunho", "draft", agent=agent),
        make_step("aprovacao", "approval", name="Aprovação manual"),
        make_step("publicar", "publish", config={"status": "published"}),
    ])
    run = create_run_service(staff, workflow.pk, topic="Django")
    url = f"/workflows/runs/{run.id}/approval"
    conflict = staff_api.post(url, {"action": "approve"})
    assert conflict.status_code == 409
    assert conflict.json()["code"] == "run_not_waiting"

    assert run_workflow_tick() == 1
    assert run_workflow_tick() == 1
    missing_comment = staff_api.post(url, {"action": "changes"})
    assert missing_comment.status_code == 422
    assert (missing_comment.json()["code"], missing_comment.json()["field"]) == ("comment_required", "comment")
    blank_comment = staff_api.post(url, {"action": "changes", "comment": "   "})
    assert blank_comment.status_code == 422
    assert blank_comment.json()["code"] == "comment_required"

    invalid_article = staff_api.post(url, {
        "action": "approve",
        "article": {
            "title": "Título", "excerpt": "Resumo", "meta_description": "m" * 161,
            "content": "Texto", "tags": [],
        },
    })
    assert invalid_article.status_code == 422
    run.refresh_from_db()
    assert run.status == "waiting"

    response = staff_api.post(url, {
        "action": "approve",
        "comment": "Aprovado com edição",
        "article": {
            "title": "  Título editado  ",
            "excerpt": "Resumo editado",
            "meta_description": "m" * 160,
            "content": "# Título editado\n\n## Novidade\n\nTexto novo",
            "tags": ["#Django", "django", " IA "],
        },
    })
    assert response.status_code == 200, response.content
    decided = response.json()
    assert decided["status"] == "running" and decided["current_step"] == "publicar"
    approval_step = next(step for step in decided["steps"] if step["kind"] == "approval")
    assert approval_step["status"] == "succeeded"
    assert approval_step["output"]["decision"] == "approve"
    assert approval_step["output"]["decided_by"] == staff.name
    assert approval_step["output"]["comment"] == "Aprovado com edição"
    assert approval_step["output"]["decided_at"]

    again = staff_api.post(url, {"action": "reject"})
    assert again.status_code == 409 and again.json()["code"] == "run_not_waiting"

    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.article.title == "Título editado"
    assert run.article.content == "## Novidade\n\nTexto novo"
    assert len(run.article.meta_description) == 155
    assert set(run.article.tags.values_list("name", flat=True)) == {"django", "ia"}
