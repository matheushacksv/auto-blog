"""Estimates based on recorded usage and public standard API rates."""

import re
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Literal

from django.db.models import Case, Q, Sum, Value, When
from django.utils import timezone
from ninja import Schema

from apps.agents.catalog import PROVIDERS
from apps.agents.models import GenerationJob
from apps.workflows.models import StepKind, WorkflowStepRun
from core.exceptions import InvalidData
from core.permissions import ensure_staff

# USD per million tokens at the standard text rate. Historical records lack
# the per-request breakdown needed for cache discounts and long-context tiers.
TEXT_RATES = {
    "claude-opus-5-5": ("4", "20"),
    "claude-sonnet-5-5": ("2", "10"),
    "claude-haiku-5-5": ("0.10", "0.50"),
    "claude-opus-4-6": ("5", "25"),
    "claude-sonnet-4-6": ("3", "15"),
    "claude-haiku-4-5": ("1", "5"),
    "gpt-5.4": ("2.50", "15"),
    "gpt-5.4-mini": ("0.75", "4.50"),
    "gpt-5.4-nano": ("0.20", "1.25"),
}


IMAGE_RATES = {
    "gpt-image-2": {"input": "5", "output": "30"},
    "gpt-image-2.5-flare": {"input": "5", "output": "30"},
}
WEB_SEARCH_USD = Decimal("0.01")


class UsageFilters(Schema):
    start: date | None = None
    end: date | None = None
    provider: Literal["anthropic", "openai", "unknown"] | None = None
    source: Literal["agent", "workflow"] | None = None


def _provider(model, image):
    if image:
        return "openai"
    for name, config in PROVIDERS.items():
        if config["pattern"].match(model):
            return name
    return "unknown"


def _estimate(model, image, input_tokens, output_tokens):
    return estimate_cost(model, input_tokens, output_tokens, image)


def estimate_cost(model: str, input_tokens: int, output_tokens: int, image: bool = False) -> Decimal | None:
    base = re.sub(r"-(?:\d{4}-\d{2}-\d{2}|\d{8})$", "", model)
    if image:
        prices = IMAGE_RATES.get(base)
        rates = (prices["input"], prices["output"]) if prices else None
    else:
        rates = TEXT_RATES.get(base)
    if rates is None:
        return None
    return (input_tokens * Decimal(rates[0]) + output_tokens * Decimal(rates[1])) / 1_000_000


def admin_usage_service(user, filters):
    ensure_staff(user)
    today = timezone.localdate()
    end = filters.end or today
    start = filters.start or date.fromordinal(max(1, end.toordinal() - 29))
    if start > end or end - start >= timedelta(days=366) or end > today:
        raise InvalidData("Escolha um intervalo válido de até 366 dias.")

    zone = timezone.get_current_timezone()
    start_at = datetime.combine(start, time.min, tzinfo=zone)
    end_at = datetime.combine(end + timedelta(days=1), time.min, tzinfo=zone)
    recorded = Q(input_tokens__gt=0) | Q(output_tokens__gt=0)
    period = Q(finished_at__gte=start_at, finished_at__lt=end_at)
    rows = []

    def add(source, queryset, *extra_fields):
        for row in queryset.filter(period & recorded).order_by().values("model_used", *extra_fields).annotate(
            input=Sum("input_tokens"), output=Sum("output_tokens"),
        ):
            model = row["model_used"]
            image = row.get("is_image", False)
            provider = _provider(model, image)
            if filters.provider and provider != filters.provider:
                continue
            rows.append({
                "source": source, "provider": provider, "model": model, "image": image,
                "input_tokens": row["input"], "output_tokens": row["output"],
                "cost_usd": _estimate(model, image, row["input"], row["output"]),
            })

    if filters.source != "workflow":
        add("agent", GenerationJob.objects.all())
    if filters.source != "agent":
        # Workflow totals already include step runs. Count only the steps here.

        steps = WorkflowStepRun.objects.annotate(
            is_image=Case(When(kind=StepKind.IMAGE, then=Value(True)), default=Value(False))
        )
        add("workflow", steps, "is_image")

    priced = [row["cost_usd"] for row in rows if row["cost_usd"] is not None]
    return {
        "start": start, "end": end,
        "input_tokens": sum(row["input_tokens"] for row in rows),
        "output_tokens": sum(row["output_tokens"] for row in rows),
        "unpriced_tokens": sum(row["input_tokens"] + row["output_tokens"] for row in rows if row["cost_usd"] is None),
        "cost_usd": sum(priced, Decimal(0)) if priced or not rows else None,
        "rows": sorted(rows, key=lambda row: (row["cost_usd"] is None, -(row["cost_usd"] or 0), row["model"], row["source"])),
    }
