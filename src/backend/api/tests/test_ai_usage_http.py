from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest

from apps.agents.models import GenerationJob
from apps.workflows.models import WorkflowRun, WorkflowStepRun

pytestmark = pytest.mark.django_db


def test_usage_filters_and_pricing(staff_api, agent_factory, workflow_factory):
    utc = ZoneInfo("UTC")
    # Both UTC timestamps are on Dec 2. Only the first is on Dec 1 in Brasília.
    inside = datetime(2025, 12, 2, 2, 59, tzinfo=utc)
    outside = datetime(2025, 12, 2, 3, tzinfo=utc)
    agent = agent_factory()
    for finished in (inside, outside):
        GenerationJob.objects.create(
            agent=agent, scheduled_for=finished, finished_at=finished, input_tokens=1000, output_tokens=100,
            model_used="gpt-5.4-mini-2026-03-17",
        )
    run = WorkflowRun.objects.create(workflow=workflow_factory(), scheduled_for=inside, input_tokens=99999)
    for model, kind, input_tokens in (
        ("claude-opus-5-5", "draft", 1000),
        ("gpt-image-1", "image", 100),
        ("unpriced", "review", 5),
    ):
        WorkflowStepRun.objects.create(
            run=run, step_key=kind, kind=kind, iteration=1, started_at=inside, finished_at=inside,
            model_used=model, input_tokens=input_tokens, output_tokens=100,
        )

    url = "/admin/ai-usage?start=2025-12-01&end=2025-12-01"
    response = staff_api.get(url)
    assert response.status_code == 200, response.content
    report = response.json()
    assert (report["input_tokens"], report["output_tokens"], report["unpriced_tokens"]) == (2105, 400, 305)
    assert Decimal(str(report["cost_usd"])) == Decimal("0.0072")
    assert len(report["rows"]) == 4

    agent_report = staff_api.get(url + "&source=agent&provider=openai").json()
    assert agent_report["input_tokens"] == 1000
    assert Decimal(str(agent_report["cost_usd"])) == Decimal("0.0012")

    image_report = staff_api.get(url + "&source=workflow&provider=openai").json()
    assert image_report["cost_usd"] is None
    assert image_report["unpriced_tokens"] == 200
    assert image_report["rows"][0]["image"] is True


def test_usage_rejects_invalid_range(staff_api):
    assert staff_api.get("/admin/ai-usage?start=2025-12-02&end=2025-12-01").status_code == 422
    assert staff_api.get("/admin/ai-usage?start=2024-12-01&end=2025-12-02").status_code == 422


def test_usage_is_staff_only(api_as, user_factory):
    assert api_as(user_factory()).get("/admin/ai-usage").status_code == 403
