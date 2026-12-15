import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from itertools import count

import pytest
from django.conf import settings
from django.db import close_old_connections
from django.utils import timezone

from apps.articles.models import Article
from apps.notifications.models import Notification
from apps.workflows.schemas import ApprovalArticleIn
from apps.workflows.services import (
    create_run_service,
    create_workflow_service,
    decide_approval_service,
)
from apps.workflows.worker import (
    claim_next_step,
    expire_approvals,
    recover_stale_runs,
    run_workflow_tick,
)
from core.exceptions import Conflict, InvalidData

pytestmark = pytest.mark.django_db

_seq = count(1)


def make_step(key, kind, *, agent=None, config=None, transitions=None, name=None, instructions=""):
    return {
        "key": key, "name": name or key.capitalize(), "kind": kind,
        "agent_id": agent.pk if agent else None, "instructions": instructions,
        "config": config or {}, "transitions": transitions or [],
    }


def make_workflow(staff, steps):
    return create_workflow_service(staff, name=f"Fluxo aprovação {next(_seq)}", steps=steps)


def waiting_run(staff, agent, *, approval_config=None, approval_transitions=None, name="Aprovação manual"):
    workflow = make_workflow(staff, [
        make_step("rascunho", "draft", agent=agent),
        make_step("aprovacao", "approval", config=approval_config, transitions=approval_transitions, name=name),
        make_step("publicar", "publish", config={"status": "published"}),
    ])
    run = create_run_service(staff, workflow.pk, topic="Django")
    assert run_workflow_tick() == 1  # draft
    assert run_workflow_tick() == 1  # enters approval waiting
    run.refresh_from_db()
    assert run.status == "waiting" and run.current_step == "aprovacao"
    return workflow, run


def test_approval_pauses_run_and_claim_and_recovery_ignore_waiting(staff, agent_factory):
    agent = agent_factory()
    _, run = waiting_run(staff, agent)
    attempt = run.steps.get(kind="approval")
    assert attempt.status == "waiting"
    assert attempt.output["waiting_until"] is None
    assert attempt.finished_at is None

    now = timezone.now()
    assert claim_next_step(now) is None
    assert run_workflow_tick(now=now) == 0
    stale = now + timedelta(minutes=settings.AGENTS_JOB_STALE_MINUTES + 5)
    assert recover_stale_runs(stale) == 0
    run.refresh_from_db()
    assert run.status == "waiting" and run.current_step == "aprovacao"
    assert run.steps.count() == 2


def test_approval_requires_article(staff, workflow_factory):
    run = create_run_service(staff, workflow_factory(("approval",)).pk)
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.status == "failed" and run.error_code == "no_article_yet"
    assert run.steps.get(kind="approval").status == "failed"


def test_approve_preserves_score_and_follows_next_step_without_matching_transition(
    staff, agent_factory, fake_step_runner,
):
    agent = agent_factory()
    fake_step_runner.scores = [90]
    workflow = make_workflow(staff, [
        make_step("rascunho", "draft", agent=agent),
        make_step("revisao", "review", agent=agent, config={"threshold": 80}, transitions=[
            {"when": {"var": "score", "op": ">=", "value": 80}, "goto": "aprovacao"},
            {"when": None, "goto": "end"},
        ]),
        make_step("aprovacao", "approval", transitions=[
            {"when": {"var": "approved", "op": "==", "value": False}, "goto": "end"},
        ]),
        make_step("publicar", "publish", config={"status": "published"}),
    ])
    run = create_run_service(staff, workflow.pk, topic="Django")
    for _ in range(3):
        assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.status == "waiting" and run.current_step == "aprovacao"

    decided = decide_approval_service(staff, run.pk, "approve", comment="Pode publicar")
    assert decided.status == "running" and decided.current_step == "publicar"
    run.refresh_from_db()
    assert run.context["last_review"] == {
        "approved": True, "score": 90, "feedback": "Pode publicar", "issues": [],
    }
    attempt = run.steps.get(kind="approval")
    assert attempt.status == "succeeded"
    assert attempt.output["decision"] == "approve"
    assert attempt.output["decided_by"] == staff.name
    assert attempt.output["decided_at"]
    assert attempt.output["comment"] == "Pode publicar"

    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.status == "succeeded" and run.outcome == "published"
    assert run.article.status == "published"


def test_changes_sets_review_comment_and_transitions_to_rewrite(staff, agent_factory, fake_step_runner):
    agent = agent_factory()
    workflow = make_workflow(staff, [
        make_step("rascunho", "draft", agent=agent),
        make_step("aprovacao", "approval", transitions=[
            {"when": {"var": "approved", "op": "==", "value": False}, "goto": "reescrita"},
            {"when": None, "goto": "publicar"},
        ]),
        make_step("reescrita", "rewrite", agent=agent),
        make_step("publicar", "publish", config={"status": "published"}),
    ])
    run = create_run_service(staff, workflow.pk, topic="Django")
    assert run_workflow_tick() == 1
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.status == "waiting"

    decided = decide_approval_service(staff, run.pk, "changes", comment="  Melhore a abertura.  ")
    assert decided.status == "running" and decided.current_step == "reescrita"
    run.refresh_from_db()
    assert run.context["last_review"] == {
        "approved": False, "feedback": "Melhore a abertura.", "issues": ["Melhore a abertura."],
    }
    attempt = run.steps.get(kind="approval")
    assert attempt.output["decision"] == "changes"
    assert attempt.output["comment"] == "Melhore a abertura."

    assert run_workflow_tick() == 1  # rewrite
    rewrite_request = next(request for request in fake_step_runner.requests if request.kind == "rewrite")
    assert rewrite_request.context["last_review"] == {
        "approved": False, "feedback": "Melhore a abertura.", "issues": ["Melhore a abertura."],
    }
    assert run_workflow_tick() == 1  # publish
    run.refresh_from_db()
    assert run.status == "succeeded" and run.outcome == "published"


def test_changes_respects_max_visits_and_saves_review(staff, agent_factory):
    agent = agent_factory()
    workflow = make_workflow(staff, [
        make_step("rascunho", "draft", agent=agent),
        make_step("aprovacao", "approval", transitions=[
            {"when": {"var": "approved", "op": "==", "value": False}, "goto": "reescrita"},
            {"when": None, "goto": "publicar"},
        ]),
        make_step("reescrita", "rewrite", agent=agent, config={"max_visits": 1}),
        make_step("publicar", "publish", config={"status": "published"}),
    ])
    run = create_run_service(staff, workflow.pk, topic="Django")
    assert run_workflow_tick() == 1
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    run.context["visits"]["reescrita"] = 1
    run.save(update_fields=["context"])

    decide_approval_service(staff, run.pk, "changes", comment="Ainda precisa ajustar")
    run.refresh_from_db()
    assert run.status == "succeeded" and run.outcome == "review"
    assert run.article.status == "review"
    assert "limite de tentativas atingido" in run.steps.get(kind="approval").summary.lower()


def test_reject_ends_run_and_saves_draft(staff, agent_factory):
    agent = agent_factory()
    _, run = waiting_run(staff, agent)
    decided = decide_approval_service(staff, run.pk, "reject", comment="Não publicar")
    assert decided.status == "succeeded" and decided.outcome == "draft"
    assert decided.current_step is None and decided.finished_at is not None
    run.refresh_from_db()
    assert run.article is not None and run.article.status == "draft"
    assert run.article.title == "Artigo gerado"
    assert not run.steps.filter(kind="publish").exists()
    attempt = run.steps.get(kind="approval")
    assert attempt.status == "succeeded"
    assert attempt.output["decision"] == "reject"
    assert attempt.output["comment"] == "Não publicar"


def test_approval_article_edit_is_normalized_and_published(staff, agent_factory):
    agent = agent_factory()
    workflow = make_workflow(staff, [
        make_step("rascunho", "draft", agent=agent),
        make_step("aprovacao", "approval"),
        make_step("publicar", "publish", config={"status": "published"}),
    ])
    run = create_run_service(staff, workflow.pk, topic="Django")
    assert run_workflow_tick() == 1
    assert run_workflow_tick() == 1
    run.refresh_from_db()

    edited = ApprovalArticleIn.model_validate({
        "title": "  Título editado  ",
        "excerpt": "Resumo editado",
        "meta_description": "m" * 160,
        "content": "# Título editado\n\n## Novidade\n\nTexto novo",
        "tags": ["#Django", "django", " IA "],
    })
    notice = Notification.objects.get(dedupe_key=f"approval:{run.pk}")
    assert notice.kind == "approval_waiting" and notice.level == "info" and not notice.resolved_at
    decide_approval_service(staff, run.pk, "approve", comment="Ok", article=edited)
    notice.refresh_from_db()
    assert notice.resolved_at
    run.refresh_from_db()
    article = run.context["article"]
    assert article["title"] == "Título editado"
    assert article["content"] == "## Novidade\n\nTexto novo"
    assert len(article["meta_description"]) == 155
    assert article["tags"] == ["django", "ia"]

    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.article.title == "Título editado"
    version = run.article.versions.get()
    assert version.source == "approval" and version.created_by == staff
    assert run.article.content == "## Novidade\n\nTexto novo"
    assert len(run.article.meta_description) == 155
    assert set(run.article.tags.values_list("name", flat=True)) == {"django", "ia"}


def test_decision_conflicts_and_comment_validation(staff, agent_factory):
    agent = agent_factory()
    workflow = make_workflow(staff, [
        make_step("rascunho", "draft", agent=agent),
        make_step("aprovacao", "approval"),
        make_step("publicar", "publish", config={"status": "published"}),
    ])
    run = create_run_service(staff, workflow.pk, topic="Django")
    with pytest.raises(Conflict) as exc:
        decide_approval_service(staff, run.pk, "approve")
    assert exc.value.code == "run_not_waiting"

    assert run_workflow_tick() == 1
    assert run_workflow_tick() == 1
    with pytest.raises(InvalidData) as exc:
        decide_approval_service(staff, run.pk, "changes", comment="   ")
    assert exc.value.code == "comment_required"
    run.refresh_from_db()
    assert run.status == "waiting"

    decide_approval_service(staff, run.pk, "approve")
    with pytest.raises(Conflict) as exc:
        decide_approval_service(staff, run.pk, "reject")
    assert exc.value.code == "run_not_waiting"


@pytest.mark.django_db(transaction=True)
def test_concurrent_decisions_only_advance_once(staff, agent_factory):
    agent = agent_factory()
    workflow = make_workflow(staff, [
        make_step("rascunho", "draft", agent=agent),
        make_step("aprovacao", "approval"),
        make_step("publicar", "publish", config={"status": "published"}),
    ])
    run = create_run_service(staff, workflow.pk, topic="Django")
    assert run_workflow_tick() == 1
    assert run_workflow_tick() == 1

    barrier = threading.Barrier(2)

    def decide():
        close_old_connections()
        try:
            barrier.wait(timeout=5)
            try:
                result = decide_approval_service(staff, run.pk, "approve", comment="Ok")
                return ("ok", result.pk)
            except Conflict as exc:
                return ("conflict", exc.code)
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(lambda _: decide(), range(2)))
    assert sorted(outcomes) == [("conflict", "run_not_waiting"), ("ok", run.pk)]
    run.refresh_from_db()
    assert run.steps.filter(kind="approval").count() == 1
    assert Article.objects.count() == 0


def test_approval_timeout_review_on_tick(staff, agent_factory):
    agent = agent_factory()
    _, run = waiting_run(
        staff, agent, approval_config={"timeout_hours": 48, "on_timeout": "review"},
    )
    attempt = run.steps.get(kind="approval")
    waiting_until = datetime.fromisoformat(attempt.output["waiting_until"])
    assert waiting_until - attempt.started_at == timedelta(hours=48)

    assert expire_approvals(waiting_until - timedelta(hours=1)) == 0
    assert run_workflow_tick(now=waiting_until + timedelta(seconds=1)) == 1
    run.refresh_from_db()
    assert run.status == "succeeded" and run.outcome == "review"
    assert run.article.status == "review"
    attempt = run.steps.get(kind="approval")
    assert attempt.output["decision"] == "timeout_review"
    assert attempt.output["decided_by"] is None
    assert attempt.output["comment"] == ""


def test_approval_timeout_approve_converts_to_approved(staff, agent_factory):
    agent = agent_factory()
    workflow = make_workflow(staff, [
        make_step("rascunho", "draft", agent=agent),
        make_step("aprovacao", "approval", config={"timeout_hours": 1, "on_timeout": "approve"}, transitions=[
            {"when": {"var": "approved", "op": "==", "value": True}, "goto": "publicar"},
            {"when": None, "goto": "end"},
        ]),
        make_step("publicar", "publish", config={"status": "published"}),
    ])
    run = create_run_service(staff, workflow.pk, topic="Django")
    assert run_workflow_tick() == 1
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    attempt = run.steps.get(kind="approval")
    waiting_until = datetime.fromisoformat(attempt.output["waiting_until"])

    assert expire_approvals(waiting_until - timedelta(seconds=1)) == 0
    assert expire_approvals(waiting_until) == 1
    run.refresh_from_db()
    assert run.status == "running" and run.current_step == "publicar"
    assert run.context["last_review"] == {
        "approved": True, "score": None, "feedback": "", "issues": [],
    }
    attempt = run.steps.get(kind="approval")
    assert attempt.output["decision"] == "timeout_approve"
    assert attempt.output["decided_by"] is None
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert run.status == "succeeded" and run.outcome == "published"


def test_reviewer_horizontal_flowchart_is_published_as_is(staff, agent_factory):
    """A IA tem fluxograma largo convertido para vertical, mas a escolha de quem revisa é mantida."""
    agent = agent_factory()
    workflow = make_workflow(staff, [
        make_step("rascunho", "draft", agent=agent),
        make_step("aprovacao", "approval"),
        make_step("publicar", "publish", config={"status": "published"}),
    ])
    run = create_run_service(staff, workflow.pk, topic="Django")
    assert run_workflow_tick() == 1
    assert run_workflow_tick() == 1
    nodes = "\n".join(f"  N{i}[Etapa {i}] --> N{i + 1}[Etapa {i + 1}]" for i in range(5))
    content = f"Abertura.\n\n```mermaid\nflowchart LR\n{nodes}\n```\n\nResumo do fluxo."
    edited = ApprovalArticleIn.model_validate({"title": "Título", "content": content, "tags": []})
    decide_approval_service(staff, run.pk, "approve", article=edited)
    assert run_workflow_tick() == 1
    run.refresh_from_db()
    assert "flowchart LR" in run.article.content
