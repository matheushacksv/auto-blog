from decimal import Decimal

import pytest
from django.utils import timezone

from apps.dashboard.usage import estimate_cost
from apps.workflows.models import WorkflowRun, WorkflowStepRun
from apps.workflows.services import estimate_workflow_service

pytestmark = pytest.mark.django_db


def step(kind, agent=None, **config):
    return {
        "key": kind, "name": kind, "kind": kind, "config": config,
        "agent_id": agent.pk if agent else None, "transitions": [],
    }


def test_rates():
    assert estimate_cost("gpt-image-2.5-flare", 100, 1500, image=True) == Decimal("0.0455")
    assert estimate_cost("gpt-image-2.5-flare", 100, 1500) is None
    assert estimate_cost("gpt-5.4-mini-2026-03-17", 1000, 100) == Decimal("0.0012")


@pytest.mark.parametrize("quality", [None, "low", "medium", "high", "auto"])
def test_default_estimates(staff, agent_factory, quality):
    agent = agent_factory(model="claude-sonnet-5-5", effort="medium", use_web_search=True)
    image = step("image", **({"quality": quality} if quality else {}))
    steps = [
        step("research", agent), step("draft", agent, model="claude-opus-5-5", effort="high"),
        image, step("approval"), step("publish"),
    ]
    result = estimate_workflow_service(staff, steps, "new")
    research, draft, cover, approval, publish = result["steps"]
    assert research == {
        "kind": "research", "key": "research", "model": agent.model, "effort": "medium",
        "input_tokens": 120000, "output_tokens": 12000, "usd": "0.41", "basis": "default",
        "samples": 0, "repeats": {"min": 1, "max": 1},
    }
    assert result["notes"] == ["A pesquisa inclui até 5 buscas na web (US$ 0,05)."]
    assert (draft["model"], draft["effort"], draft["usd"]) == ("claude-opus-5-5", "high", "0.24")
    assert (cover["model"], cover["usd"]) == ("gpt-image-2.5-flare", "0.05")
    assert approval["usd"] == publish["usd"] == "0.00"
    assert result["total_min_usd"] == result["total_max_usd"] == "0.70"


def test_history_last_twenty_successes_per_search_setting(staff, workflow_factory, agent_factory):
    workflow = workflow_factory()
    now = timezone.now()
    run = WorkflowRun.objects.create(workflow=workflow, scheduled_for=now)
    for n in range(23):
        WorkflowStepRun.objects.create(
            run=run, step_key="research", kind="research", iteration=n + 1, started_at=now, finished_at=now,
            status="failed" if n == 22 else "succeeded", input_tokens=n * 2, output_tokens=n * 4,
            output={"use_web_search": True} if n == 21 else {},
        )
    for web, expected in [(False, (21, 42, 20)), (True, (42, 84, 1))]:
        agent = agent_factory(use_web_search=web)
        row = estimate_workflow_service(staff, [step("research", agent)], "new")["steps"][0]
        assert row["basis"] == "history"
        assert (row["input_tokens"], row["output_tokens"], row["samples"]) == expected


@pytest.mark.parametrize("config, visits", [({}, 3), ({"max_visits": 2}, 2), ({"max_visits": 10}, 10)])
def test_review_loop(staff, agent_factory, config, visits):
    agent = agent_factory(model="claude-sonnet-5-5")
    review, rewrite = step("review", agent), step("rewrite", agent, **config)
    review["transitions"] = [{"when": {"var": "score", "op": ">=", "value": 80}, "goto": "publish"}]
    rewrite["transitions"] = [{"when": None, "goto": "review"}]
    result = estimate_workflow_service(staff, [step("draft", agent), review, rewrite, step("publish")], "new")
    assert result["steps"][1]["repeats"] == {"min": 1, "max": visits + 1}
    assert result["steps"][2]["repeats"] == {"min": 0, "max": visits}
    assert result["total_min_usd"] == "0.20"
    assert result["total_max_usd"] == f"{Decimal('0.204') + visits * Decimal('0.188'):.2f}"
