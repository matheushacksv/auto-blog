from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from apps.agents.scheduling import MIN_INTERVAL, is_valid_cron, next_run, shortest_interval

SP = ZoneInfo("America/Sao_Paulo")


@pytest.mark.parametrize("expr", ["0 9 * * *", "30 8 * * 1-5", "0 */6 * * *", "0 9 1 * *"])
def test_valid(expr):
    assert is_valid_cron(expr)


@pytest.mark.parametrize("expr", ["", "abc", "61 * * * *", "* * * *", "0 0 * * * *", "@daily"])
def test_invalid(expr):
    assert not is_valid_cron(expr)


def test_next_run_uses_local_timezone():
    after = datetime(2026, 12, 10, 10, 0, tzinfo=SP)  # 10h em São Paulo
    nxt = next_run("0 9 * * *", after=after)
    assert nxt == datetime(2026, 12, 11, 9, 0, tzinfo=SP)
    assert nxt.utcoffset() == timedelta(0)  # devolvido em UTC (12h UTC = 9h em SP)
    assert nxt.hour == 12


def test_next_run_same_day():
    after = datetime(2026, 12, 10, 8, 0, tzinfo=SP)
    assert next_run("0 9 * * *", after=after) == datetime(2026, 12, 10, 9, 0, tzinfo=SP)


def test_next_run_is_strictly_after():
    after = datetime(2026, 12, 10, 9, 0, tzinfo=SP)
    assert next_run("0 9 * * *", after=after).day == 11


@pytest.mark.parametrize(
    ("expr", "interval"),
    [("0 * * * *", timedelta(hours=1)), ("0 9 * * *", timedelta(days=1)), ("*/15 * * * *", timedelta(minutes=15))],
)
def test_shortest_interval(expr, interval):
    assert shortest_interval(expr) == interval


def test_min_interval_is_one_hour():
    assert MIN_INTERVAL == timedelta(hours=1)
