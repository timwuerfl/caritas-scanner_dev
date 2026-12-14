"""Monitoring questions, their evidence and version history, behind the session cookie."""
from __future__ import annotations

import logging
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from typing import Annotated
from zoneinfo import ZoneInfo

from anthropic import APIError
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from mhs.api.auth import require_session
from mhs.config import settings
from mhs.db.engine import get_session
from mhs.db.models import Judgement, Question, Signal, question_id_seq, utcnow
from mhs.llm import client as llm
from mhs.questions.balance import WeekPoint, balance_series, movement
from mhs.questions.judge import MOCK_MODEL
from mhs.questions.load import lock_catalogue
from mhs.questions.review import QuestionReview, ReviewResult, review_question

router = APIRouter(dependencies=[Depends(require_session)])
log = logging.getLogger(__name__)

SERIES_WEEKS = 12
LATEST_PER_QUESTION = 3
EVIDENCE_MAX = 100

_NEWEST_FIRST = (Signal.published_at.desc(), Judgement.created_at.desc(), Judgement.id)


def _tz() -> ZoneInfo:
    # Weeks are the readers' weeks (the Lagebericht is written Thursday evening, Berlin time).
    return ZoneInfo(settings.report_timezone)


def _local_date(dt: datetime) -> date:
    return dt.astimezone(_tz()).date()


def _today() -> date:
    return datetime.now(_tz()).date()


def _published_range(since: date | None, until: date | None) -> list:
    if since and until and since > until:
        raise HTTPException(status_code=422, detail="Invalid evidence date range")
    bounds = []
    if since:
        bounds.append(Signal.published_at >= datetime.combine(since, time.min, tzinfo=_tz()))
    if until:
        bounds.append(Signal.published_at < datetime.combine(until, time.min, tzinfo=_tz()) + timedelta(days=1))
    return bounds


def judgement_out(j: Judgement, s: Signal) -> dict:
    """JudgementOut — one shape wherever a judgement is shown (needs s.source and s.feed_item loaded)."""
    return {
        "id": str(j.id),
        "question_id": j.question_id,
        "direction": j.direction,
        "strength": j.strength,
        "weight": j.weight,
        "quote": j.quote,
        "rationale_de": j.rationale_de,
        "model": j.model,
        "created_at": j.created_at.isoformat() if j.created_at else None,
        "signal": {
            "id": str(s.id),
            "headline_de": s.headline_de,
            "layer": s.source.layer if s.source else None,
            "source_name": s.source.name if s.source else None,
            "url": s.feed_item.url if s.feed_item else None,
            "published_at": s.published_at.isoformat() if s.published_at else None,
        },
    }


def _shown() -> list:
    """With a key set, keyword-mock judgements left from before are not evidence: they move no
    balance and are not listed. Without one, everything there is is shown."""
    return [Judgement.model != MOCK_MODEL] if settings.llm_enabled else []


def _question_head(q: Question) -> dict:
    return {
        "id": q.id, "sort": q.sort,
        "version": q.version, "revision": q.revision,
        "archived_at": q.archived_at, "replaces_id": q.replaces_id,
        "title_de": q.title_de,
        "driver_de": q.driver_de,
        "for_label_de": q.for_label_de,
        "against_label_de": q.against_label_de,
    }


Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]


class QuestionFields(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title_de: Title
    driver_de: Description
    for_label_de: Label
    against_label_de: Label
    for_de: Description
    against_de: Description
    sources_de: Annotated[str, StringConstraints(strip_whitespace=True, max_length=3000)] = ""

    def values(self) -> dict:
        return self.model_dump(include=set(QuestionFields.model_fields))


class QuestionEdit(QuestionFields):
    revision: int = Field(ge=1)
    correction: bool = False


class QuestionStatus(BaseModel):
    revision: int = Field(ge=1)
    archived: bool


async def _successor_id(session: AsyncSession, question_id: str) -> str | None:
    return await session.scalar(select(Question.id).where(Question.replaces_id == question_id))


async def _editable(session: AsyncSession, question_id: str, revision: int) -> Question:
    await lock_catalogue(session)
    q = await session.get(Question, question_id)
    if q is None:
        raise HTTPException(status_code=404, detail="Question not found")
    if q.revision != revision or await _successor_id(session, q.id):
        raise HTTPException(status_code=409, detail="The question has changed or has been replaced")
    return q


async def _new_id(session: AsyncSession) -> str:
    number = (await session.execute(select(question_id_seq.next_value()))).scalar_one()
    return f"q{number:02d}"


@router.get("/questions/catalogue")
async def question_catalogue(session: AsyncSession = Depends(get_session)) -> list[dict]:
    questions = (await session.scalars(select(Question).order_by(Question.sort, Question.version.desc()))).all()
    successors = {q.replaces_id: q.id for q in questions if q.replaces_id}
    return [{**_question_head(q), "replaced_by_id": successors.get(q.id)} for q in questions]


@router.post("/questions/review")
async def review_question_field(body: QuestionReview) -> ReviewResult:
    try:
        return await review_question(body)
    except llm.LLMUnavailable as exc:
        raise HTTPException(status_code=503, detail="Question review requires an OpenRouter API key") from exc
    except (APIError, llm.LLMAuthError, llm.LLMEmptyCompletion, llm.LLMRequestError, ValidationError) as exc:
        log.warning("Question review failed: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Question review is temporarily unavailable") from exc


@router.post("/questions", status_code=201)
async def create_question(body: QuestionFields, session: AsyncSession = Depends(get_session)) -> dict:
    await lock_catalogue(session)
    position = (await session.scalar(select(func.max(Question.sort)))) or 0
    q = Question(id=await _new_id(session), sort=position + 1, **body.values())
    session.add(q)
    await session.commit()
    return {"id": q.id}


@router.put("/questions/{question_id}")
async def edit_question(question_id: str, body: QuestionEdit, session: AsyncSession = Depends(get_session)) -> dict:
    q = await _editable(session, question_id, body.revision)
    values = body.values()
    if all(getattr(q, key) == value for key, value in values.items()):
        return {"id": q.id}
    q.revision += 1
    if body.correction:
        for key, value in values.items():
            setattr(q, key, value)
    else:
        replacement = Question(id=await _new_id(session), sort=q.sort, version=q.version + 1,
                               archived_at=q.archived_at, replaces_id=q.id, **values)
        q.archived_at = q.archived_at or utcnow()
        session.add(replacement)
        q = replacement
    await session.commit()
    return {"id": q.id}


@router.put("/questions/{question_id}/status")
async def set_question_status(question_id: str, body: QuestionStatus,
                              session: AsyncSession = Depends(get_session)) -> dict:
    q = await _editable(session, question_id, body.revision)
    if body.archived != (q.archived_at is not None):
        q.archived_at = utcnow() if body.archived else None
        q.revision += 1
        await session.commit()
    return {"id": q.id}


def _tilt(series: list[WeekPoint]) -> dict:
    return {
        "balance": round(series[-1].balance, 3) if series else 0.0,
        "movement": movement(series),
        "series": [{"week": p.week.isoformat(), "net": round(p.net, 3), "balance": round(p.balance, 3), "n": p.n}
                   for p in series],
        # Over the series window, so the counts read with the sparkline.
        "counts": {"for": sum(p.n_for for p in series), "against": sum(p.n_against for p in series)},
    }


async def _series_by_question(session: AsyncSession, question_id: str | None = None) -> dict[str, list[WeekPoint]]:
    stmt = (select(Judgement.question_id, Signal.published_at, Judgement.direction, Judgement.weight)
            .join(Signal, Signal.id == Judgement.signal_id)
            .where(*_shown()))
    if question_id is not None:
        stmt = stmt.where(Judgement.question_id == question_id)
    rows: dict[str, list[tuple[date, str, int]]] = defaultdict(list)
    for qid, published, direction, weight in (await session.execute(stmt)).all():
        rows[qid].append((_local_date(published), direction, weight))
    today = _today()
    return {qid: balance_series(js, weeks=SERIES_WEEKS, today=today) for qid, js in rows.items()}


def _empty_series() -> list[WeekPoint]:
    return balance_series([], weeks=SERIES_WEEKS, today=_today())


def _with_signal():
    return (selectinload(Signal.source), selectinload(Signal.feed_item))


async def _latest(session: AsyncSession) -> dict[str, list[dict]]:
    rank = func.row_number().over(partition_by=Judgement.question_id, order_by=_NEWEST_FIRST).label("rk")
    ranked = (select(Judgement.id.label("jid"), rank)
              .join(Signal, Signal.id == Judgement.signal_id)
              .where(*_shown())
              .subquery())
    stmt = (select(Judgement, Signal)
            .join(Signal, Signal.id == Judgement.signal_id)
            .join(ranked, ranked.c.jid == Judgement.id)
            .where(ranked.c.rk <= LATEST_PER_QUESTION)
            .options(*_with_signal())
            .order_by(Judgement.question_id, *_NEWEST_FIRST))
    out: dict[str, list[dict]] = defaultdict(list)
    for j, s in (await session.execute(stmt)).all():
        out[j.question_id].append(judgement_out(j, s))
    return out


@router.get("/questions")
async def list_questions(session: AsyncSession = Depends(get_session),
                         since: date | None = None, until: date | None = None) -> list[dict]:
    questions = (await session.scalars(
        select(Question).where(Question.archived_at.is_(None)).order_by(Question.sort)
    )).all()
    if not questions:
        return []
    series = await _series_by_question(session)
    latest = await _latest(session)
    bounds = _published_range(since, until)
    counts = dict((await session.execute(
        select(Judgement.question_id, func.count()).join(Signal, Signal.id == Judgement.signal_id)
        .where(Judgement.question_id.in_([q.id for q in questions]), *bounds, *_shown())
        .group_by(Judgement.question_id)
    )).all()) if bounds else None
    return [
        {**_question_head(q), **_tilt(series.get(q.id) or _empty_series()), "latest": latest.get(q.id, []),
         "period_count": counts.get(q.id, 0) if counts is not None else None}
        for q in questions
    ]


@router.get("/questions/{question_id}")
async def get_question(question_id: str, session: AsyncSession = Depends(get_session),
                       since: date | None = None, until: date | None = None) -> dict:
    q = await session.get(Question, question_id)
    if q is None:
        raise HTTPException(status_code=404, detail="not found")
    series = (await _series_by_question(session, q.id)).get(q.id) or _empty_series()
    bounds = _published_range(since, until)
    rows = (await session.execute(
        select(Judgement, Signal)
        .join(Signal, Signal.id == Judgement.signal_id)
        .where(Judgement.question_id == q.id, *bounds, *_shown())
        .options(*_with_signal())
        .order_by(*_NEWEST_FIRST)
        .limit(None if bounds else EVIDENCE_MAX)
    )).all()
    evidence = [judgement_out(j, s) for j, s in rows]
    return {
        **_question_head(q), **_tilt(series),
        "replaced_by_id": await _successor_id(session, q.id),
        "latest": evidence[:LATEST_PER_QUESTION],
        "for_de": q.for_de,
        "against_de": q.against_de,
        "sources_de": q.sources_de,
        "evidence": evidence,
    }
