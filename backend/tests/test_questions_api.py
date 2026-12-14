"""/api/questions: the fifteen as a ledger with balance, movement, a 12-week series and the
latest evidence; /api/questions/{id} with the report's evidence descriptions and every quote."""
import json
import uuid
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from httpx import ASGITransport

from mhs.api import auth
from mhs.api import questions as questions_api
from mhs.config import settings
from mhs.db.engine import get_session
from mhs.db.models import FeedItem, Judgement, Signal, Source
from mhs.questions.judge import judge_pending
from mhs.questions.load import FIELDS, load_questions, seed_questions, upsert_questions
from mhs.report.run import write_report

DATA = Path(__file__).resolve().parents[2] / "data"


def _app() -> FastAPI:
    # main.py is wired by the orchestrator; mount the router the way it will.
    app = FastAPI()
    app.include_router(auth.router, prefix="/api")
    app.include_router(questions_api.router, prefix="/api")
    return app


@pytest.fixture
async def client(db_session):
    app = _app()

    async def _override():
        yield db_session

    app.dependency_overrides[get_session] = _override
    async with httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        yield c


async def _login(c):
    assert (await c.post("/api/login", json={"password": settings.app_password})).status_code == 200


def _at(d: date) -> datetime:
    return datetime.combine(d, time(10, 0), tzinfo=timezone.utc)


@pytest.fixture
async def seeded(db_session):
    await upsert_questions(db_session, load_questions(DATA / "questions.yaml"))
    src = Source(slug="lk-presse", name="Landratsamt Miesbach", layer="landkreis", authority="high",
                 scope="landkreis", method="rss", url="https://l.test/rss", collect=True)
    db_session.add(src)
    await db_session.flush()
    today = datetime.now(timezone.utc).date()
    sigs = []
    for i in range(5):
        key = uuid.uuid4().hex
        item = FeedItem(source_id=src.id, external_id=key, title=f"Kreisumlage {i}", url=f"https://l.test/{i}",
                        canonical_url=f"https://l.test/{key}", content_hash=key)
        db_session.add(item)
        await db_session.flush()
        s = Signal(feed_item_id=item.id, source_id=src.id, headline_de=f"Kreisumlage steigt ({i})",
                   signal_type="budget", is_founder=True, regional_relevance=1.0,
                   published_at=_at(today - timedelta(days=7 * i)), judged_by="mock")
        db_session.add(s)
        sigs.append(s)
    await db_session.flush()
    # q02: five "for" judgements spread over five weeks; q03: one "against" six months ago.
    for i, s in enumerate(sigs):
        db_session.add(Judgement(signal_id=s.id, question_id="q02", direction="for", strength="moderate", weight=2,
                                 quote=f"Kreisumlage steigt ({i})", rationale_de="Umlage verdrängt.",
                                 model="mock"))
    old = Signal(source_id=src.id, headline_de="Lotsen-Projekt befristet verlängert",
                 signal_type="decision", is_founder=True, regional_relevance=1.0,
                 published_at=_at(today - timedelta(days=180)), judged_by="mock")
    db_session.add(old)
    await db_session.flush()
    db_session.add(Judgement(signal_id=old.id, question_id="q03", direction="against", strength="weak", weight=1,
                             quote="Lotsen-Projekt befristet verlängert", rationale_de="Bleibt Projekt.",
                             model="mock"))
    await db_session.commit()
    return {"signals": sigs, "old": old}


async def test_questions_need_a_session(client, seeded):
    assert (await client.get("/api/questions")).status_code == 401
    assert (await client.get("/api/questions/q02")).status_code == 401
    assert (await client.get("/api/questions/catalogue")).status_code == 401
    assert (await client.post("/api/questions", json={})).status_code == 401
    assert (await client.post("/api/questions/review", json={})).status_code == 401
    assert (await client.put("/api/questions/q02/status", json={"revision": 1, "archived": True})).status_code == 401


async def test_question_review_checks_the_unsaved_draft_without_updating_the_catalogue(client, seeded, monkeypatch):
    await _login(client)
    original = (await client.get("/api/questions/q02")).json()
    draft = {
        "field": "for_de", "text": "Förderung angekündigt",
        "context": {"title_de": "Wird aus dem Piloten ein Dauerangebot?", "against_de": "Nur befristet verlängert"},
    }
    assert (await client.post("/api/questions/review", json=draft)).status_code == 503
    assert (await client.post("/api/questions/review", json={**draft, "field": "revision"})).status_code == 422
    # German only: there is no English field to review and no feedback language to choose.
    assert (await client.post("/api/questions/review", json={**draft, "field": "for_en"})).status_code == 422
    assert (await client.post("/api/questions/review", json={**draft, "feedback_language": "en"})).status_code == 422
    assert (await client.post("/api/questions/review", json={
        **draft, "context": {"title_en": "Will the pilot become permanent?"}})).status_code == 422
    monkeypatch.setattr(settings, "openrouter_api_key", "test-key")

    async def complete_json(**request):
        assert request["model"] == settings.extraction_model
        assert "Selected field: for_de." in request["system"] and "Replacement character limit: 3000." in request["system"]
        assert "Write the assessment in German" in request["system"] and "English" not in request["system"]
        assert json.loads(request["user"]) == {"text": draft["text"], "context": draft["context"]}
        return {
            "assessment": "Eine Ankündigung belegt weniger als ein verabschiedeter Haushalt.",
            "suggestion": "Ein verabschiedeter Haushalt enthält einen dauerhaften Ansatz.",
        }

    monkeypatch.setattr("mhs.questions.review.llm.complete_json", complete_json)
    response = await client.post("/api/questions/review", json=draft)
    assert response.status_code == 200
    assert response.json()["suggestion"] == "Ein verabschiedeter Haushalt enthält einen dauerhaften Ansatz."
    current = (await client.get("/api/questions/q02")).json()
    assert current["for_de"] == original["for_de"] and current["revision"] == original["revision"]


async def test_question_versions_preserve_evidence_and_exclude_the_archive_from_new_reports(
    client, seeded, db_session, monkeypatch,
):
    await _login(client)
    original = (await client.get("/api/questions/q02")).json()
    before = await write_report(db_session)
    assert before and any(q["question_id"] == "q02" for q in before.payload["questions"])

    fields = {field: original[field] for field in FIELDS}
    fixed = await client.put("/api/questions/q02", json={
        **fields, "title_de": "Korrigierte Schreibweise", "revision": original["revision"], "correction": True,
    })
    assert fixed.json() == {"id": "q02"}
    corrected = (await client.get("/api/questions/q02")).json()
    assert corrected["evidence"] == original["evidence"]
    assert (await client.put("/api/questions/q02", json={**fields, "revision": original["revision"]})).status_code == 409

    edited = await client.put("/api/questions/q02", json={
        **fields, "title_de": "Wird ein Rufbus eingerichtet?", "for_de": "Ein neuer Rufbus",
        "revision": corrected["revision"],
    })
    assert edited.status_code == 200
    current_id = edited.json()["id"]
    current = (await client.get(f"/api/questions/{current_id}")).json()
    old = (await client.get("/api/questions/q02")).json()
    assert current["version"] == 2 and current["sort"] == old["sort"] == 2
    assert current["replaces_id"] == "q02" and old["replaced_by_id"] == current_id
    assert old["title_de"] == "Korrigierte Schreibweise" and old["evidence"] == original["evidence"]
    assert current["evidence"] == [] and not [k for k in current if k.endswith("_en")]
    assert "q02" not in {q["id"] for q in (await client.get("/api/questions")).json()}
    assert (await client.put("/api/questions/q02/status", json={"revision": old["revision"], "archived": False})).status_code == 409

    assert await seed_questions(db_session, load_questions(DATA / "questions.yaml")) == 0
    assert (await client.get("/api/questions/q02")).json()["title_de"] == old["title_de"]
    after = await write_report(db_session)
    assert after and all(q["question_id"] != "q02" for q in after.payload["questions"])

    db_session.add(Signal(
        source_id=seeded["signals"][0].source_id, headline_de="Ein neuer Rufbus startet im Ort",
        signal_type="decision", is_founder=True, regional_relevance=1.0,
    ))
    await db_session.commit()
    await judge_pending(db_session)
    assert [j["quote"] for j in (await client.get(f"/api/questions/{current_id}")).json()["evidence"]] == [
        "Ein neuer Rufbus startet im Ort",
    ]

    async def live_judge(system, _user):
        assert "q02 —" not in system[0]["text"]
        assert f"{current_id} — Wird ein Rufbus eingerichtet?" in system[0]["text"]
        return {"judgements": []}

    with monkeypatch.context() as patch:
        patch.setattr(settings, "openrouter_api_key", "test-key")
        patch.setattr("mhs.questions.judge._judge_live", live_judge)
        assert (await judge_pending(db_session)).judged > 0
    assert (await client.get("/api/questions/q02")).json()["evidence"] == original["evidence"]


async def test_add_archive_reactivate_and_empty_ledger(client, seeded):
    await _login(client)
    sample = load_questions(DATA / "questions.yaml")[0]
    fields = {key: value for key, value in sample.items() if key.endswith("_de")}
    invalid = await client.post("/api/questions", json={**fields, "title_de": "   "})
    assert invalid.status_code == 422
    # German only: a question has no English fields to set.
    assert (await client.post("/api/questions", json={**fields, "title_en": "Room?"})).status_code == 422
    response = await client.post("/api/questions", json=fields)
    assert response.status_code == 201
    new_id = response.json()["id"]
    ledger = (await client.get("/api/questions")).json()
    assert len(ledger) == 16 and ledger[-1]["id"] == new_id
    for q in ledger:
        response = await client.put(f"/api/questions/{q['id']}/status", json={"revision": q["revision"], "archived": True})
        assert response.status_code == 200
    assert (await client.get("/api/questions")).json() == []
    catalogue = (await client.get("/api/questions/catalogue")).json()
    assert len(catalogue) == 16 and all(q["archived_at"] for q in catalogue)
    revision = next(q["revision"] for q in catalogue if q["id"] == "q01")
    response = await client.put("/api/questions/q01/status", json={"revision": revision, "archived": False})
    assert response.status_code == 200
    assert [q["id"] for q in (await client.get("/api/questions")).json()] == ["q01"]


async def test_ledger_lists_the_fifteen_with_balance_movement_series_and_latest(client, seeded):
    await _login(client)
    r = await client.get("/api/questions")
    assert r.status_code == 200
    body = r.json()
    assert [q["id"] for q in body] == [f"q{i:02d}" for i in range(1, 16)]
    q02 = body[1]
    for key in ("sort", "title_de", "driver_de", "for_label_de", "against_label_de"):
        assert q02[key] not in (None, "")
    assert not [k for k in q02 if k.endswith("_en")]  # German only
    assert q02["for_label_de"] == "Umlagen verdrängen"
    assert q02["balance"] > 0 and q02["movement"] == "for"
    assert len(q02["series"]) == 12
    assert set(q02["series"][0]) == {"week", "net", "balance", "n"}
    weeks = [date.fromisoformat(p["week"]) for p in q02["series"]]
    assert weeks == sorted(weeks) and all(w.weekday() == 0 for w in weeks)
    assert sum(p["n"] for p in q02["series"]) == 5
    assert q02["counts"] == {"for": 5, "against": 0}
    # latest: at most three, newest signal first, with the signal it rests on.
    latest = q02["latest"]
    assert [j["quote"] for j in latest] == ["Kreisumlage steigt (0)", "Kreisumlage steigt (1)", "Kreisumlage steigt (2)"]
    j = latest[0]
    assert set(j) == {"id", "question_id", "direction", "strength", "weight", "quote", "rationale_de",
                      "model", "created_at", "signal"}
    assert set(j["signal"]) == {"id", "headline_de", "layer", "source_name", "url", "published_at"}
    assert j["signal"]["layer"] == "landkreis" and j["signal"]["source_name"] == "Landratsamt Miesbach"
    assert j["signal"]["url"] == "https://l.test/0" and j["signal"]["headline_de"] == "Kreisumlage steigt (0)"
    assert j["signal"]["published_at"]
    # q03's only evidence is six months old: decayed, quiet, outside the 12-week counts.
    q03 = body[2]
    assert q03["movement"] == "quiet" and q03["counts"] == {"for": 0, "against": 0}
    assert -0.1 < q03["balance"] <= 0
    assert body[0]["movement"] == "quiet" and body[0]["balance"] == 0 and body[0]["latest"] == []


async def test_detail_carries_the_evidence_descriptions_and_every_judgement(client, seeded):
    await _login(client)
    r = await client.get("/api/questions/q02")
    assert r.status_code == 200
    d = r.json()
    assert d["id"] == "q02" and d["movement"] == "for" and len(d["series"]) == 12
    for key in ("for_de", "against_de", "sources_de"):
        assert d[key]
    assert not [k for k in d if k.endswith("_en")]  # German only
    assert [j["quote"] for j in d["evidence"]] == [f"Kreisumlage steigt ({i})" for i in range(5)]
    r3 = await client.get("/api/questions/q03")
    assert [j["direction"] for j in r3.json()["evidence"]] == ["against"]  # old evidence still listed
    assert r3.json()["evidence"][0]["signal"]["url"] is None  # a signal without a feed item


async def test_question_evidence_and_sidebar_counts_use_the_selected_dates(client, seeded):
    await _login(client)
    published = seeded["signals"][2].published_at.date().isoformat()
    bounds = {"since": published, "until": published}
    questions = (await client.get("/api/questions", params=bounds)).json()
    assert next(q for q in questions if q["id"] == "q02")["period_count"] == 1
    detail = (await client.get("/api/questions/q02", params=bounds)).json()
    assert [j["quote"] for j in detail["evidence"]] == ["Kreisumlage steigt (2)"]


async def test_live_mode_omits_mock_judgements(client, db_session, monkeypatch):
    # Review fix 1: once a key is set, keyword-mock judgements left from before must not move
    # balances or appear as evidence beside the live judge's readings.
    await upsert_questions(db_session, load_questions(DATA / "questions.yaml"))
    src = Source(slug="lk-presse", name="Landratsamt Miesbach", layer="landkreis", authority="high",
                 scope="landkreis", method="rss", url="https://l.test/rss", collect=True)
    db_session.add(src)
    await db_session.flush()
    now = datetime.now(timezone.utc)
    live_sig = Signal(source_id=src.id, headline_de="Kreisumlage steigt", signal_type="budget",
                      is_founder=True, regional_relevance=1.0, published_at=now, judged_by=settings.judge_model)
    mock_sig = Signal(source_id=src.id, headline_de="Umlage abgefedert", signal_type="budget",
                      is_founder=True, regional_relevance=1.0, published_at=now, judged_by="mock")
    db_session.add_all([live_sig, mock_sig])
    await db_session.flush()
    db_session.add_all([
        Judgement(signal_id=live_sig.id, question_id="q02", direction="for", strength="strong", weight=3,
                  quote="Kreisumlage steigt deutlich", rationale_de="a", model=settings.judge_model),
        Judgement(signal_id=mock_sig.id, question_id="q02", direction="against", strength="moderate", weight=2,
                  quote="Umlage wird abgefedert", rationale_de="a", model="mock"),
    ])
    await db_session.commit()
    await _login(client)

    # Mock mode shows everything there is.
    q02 = (await client.get("/api/questions")).json()[1]
    assert q02["counts"] == {"for": 1, "against": 1}

    monkeypatch.setattr(settings, "openrouter_api_key", "sk-test")
    q02 = (await client.get("/api/questions")).json()[1]
    assert q02["counts"] == {"for": 1, "against": 0} and q02["movement"] == "for"
    assert [j["model"] for j in q02["latest"]] == [settings.judge_model]
    d = (await client.get("/api/questions/q02")).json()
    assert [j["model"] for j in d["evidence"]] == [settings.judge_model]
    assert d["counts"] == {"for": 1, "against": 0}


async def test_unknown_question_is_404(client, seeded):
    await _login(client)
    assert (await client.get("/api/questions/q99")).status_code == 404


async def test_ledger_without_loaded_questions_is_empty(client, db_session):
    await _login(client)
    r = await client.get("/api/questions")
    assert r.status_code == 200 and r.json() == []
