from datetime import UTC, datetime, timedelta

from croniter import croniter
from django.utils import timezone

MIN_INTERVAL = timedelta(hours=1)


def is_valid_cron(expression: str) -> bool:
    return croniter.is_valid(expression) and len(expression.split()) == 5


def next_run(expression: str, after: datetime | None = None) -> datetime:
    """Próxima execução após `after`, interpretando o cron no fuso local (settings.TIME_ZONE).

    Devolve em UTC, igual ao que o banco devolve, para a API serializar sempre do mesmo jeito.
    """
    base = timezone.localtime(after or timezone.now())
    return croniter(expression, base).get_next(datetime).astimezone(UTC)


def scheduled_next_run(item) -> datetime | None:
    if not item.is_active or item.paused_at or not item.cron_expression or getattr(item, "flow_only", False):
        return None
    return next_run(item.cron_expression)


def shortest_interval(expression: str, samples: int = 48) -> timedelta:
    """Menor intervalo entre execuções consecutivas (protege contra cron agressivo demais)."""
    it = croniter(expression, timezone.localtime())
    runs = [it.get_next(datetime) for _ in range(samples)]
    return min(b - a for a, b in zip(runs, runs[1:]))
