"""Calendar boundaries for reports selected in the reader's time zone."""
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from mhs.config import settings

ReportKind = Literal["w", "m", "q"]


@dataclass(frozen=True)
class ReportPeriod:
    kind: ReportKind
    start: date
    end: date
    through: date
    since: datetime
    until: datetime


def report_period(kind: ReportKind, start: date, *, now: datetime | None = None) -> ReportPeriod:
    zone = ZoneInfo(settings.report_timezone)
    now = datetime.now(zone) if now is None else now.astimezone(zone)
    today = now.date()
    if start > today:
        raise ValueError("The report period has not started yet")
    if kind == "w":
        if start.weekday() != 0:
            raise ValueError("A week starts on Monday")
        after = start + timedelta(days=7)
    else:
        months = 1 if kind == "m" else 3
        if start.day != 1 or (start.month - 1) % months:
            raise ValueError("Invalid calendar period start")
        year, month = divmod(start.month - 1 + months, 12)
        after = date(start.year + year, month + 1, 1)
    end = after - timedelta(days=1)
    since = datetime.combine(start, time.min, tzinfo=zone)
    until = min(now, datetime.combine(end, time.max, tzinfo=zone))
    return ReportPeriod(kind, start, end, min(end, today), since, until)
