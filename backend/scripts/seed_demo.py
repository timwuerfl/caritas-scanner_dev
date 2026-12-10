"""Populate the local Docker database with fictional UI demo data."""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import select, text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession

from mhs.analyse import trends
from mhs.config import settings
from mhs.db.engine import engine
from mhs.db.models import (
    Cycle, Edge, Entity, Event, FeedItem, Judgement, Question, Signal, SignalEntity,
    SignalTopic, Source, SourceSuggestion, Story,
)
from mhs.questions.load import load_questions
from mhs.report.run import write_report

DEMO_URL = "https://scanner-demo.invalid"
DEMO_CYCLE = uuid5(NAMESPACE_URL, DEMO_URL)
QUESTIONS_FILE = Path(__file__).resolve().parents[2] / "data" / "questions.yaml"

# Headline, layer, signal type, topic, question, direction and age in days.
SIGNALS = (
    ("Beispielkreis plant gemeinsame Leitstelle", "Sample county plans a joint coordination office",
     "landkreis", "planning", "koordination", "q04", "for", 0),
    ("Mustergemeinde verlängert Lotsenprojekt", "Sample municipality extends its navigator pilot",
     "gemeinden", "decision", "verstetigung", "q03", "against", 1),
    ("Beispieldienst kürzt offene Sprechstunden", "Sample provider cuts drop-in hours",
     "wohlfahrt", "service_change", "fachkraefte", "q06", "for", 2),
    ("Mustergemeinde prüft dauerhafte Finanzierung", "Sample municipality considers long-term funding",
     "gemeinden", "budget", "verstetigung", "q03", "for", 3),
    ("Beispielkreis startet gemeinsame Bedarfsplanung", "Sample county launches joint needs assessment",
     "landkreis", "data_release", "daten", "q13", "for", 8),
    ("Beispieldienst meldet offene Stellen", "Sample provider reports vacancies",
     "wohlfahrt", "staffing", "fachkraefte", "q06", "for", 15),
)


async def seed(session: AsyncSession, now: datetime) -> None:
    existing_questions = set(await session.scalars(select(Question.id)))
    session.add_all(
        Question(**item) for item in load_questions(QUESTIONS_FILE)
        if item["id"] not in existing_questions
    )
    sources = {}
    for layer, name in (
        ("landkreis", "Beispielkreis"), ("gemeinden", "Mustergemeinde"), ("wohlfahrt", "Beispieldienst")
    ):
        source = Source(slug=f"demo-{layer}", name=f"{name} · Demo", layer=layer,
                        authority="medium", scope="gemeinde" if layer == "gemeinden" else "landkreis",
                        method="rss", url=f"{DEMO_URL}/{layer}/feed", collect=False,
                        not_collected_reason="Fiktive Quelle für den lokalen Test")
        sources[layer] = source
        session.add(source)
    county = Entity(slug="demo-beispielkreis", name="Beispielkreis · Demo",
                    kind="organisation", actor_kind="authority")
    service = Entity(slug="demo-beispieldienst", name="Beispieldienst · Demo",
                      kind="organisation", actor_kind="provider")
    session.add_all([county, service])
    await session.flush()

    demo_signals = []
    for index, (de, en, layer, kind, topic, question, direction, age) in enumerate(SIGNALS, start=1):
        created = now - timedelta(days=age, minutes=5)
        url = f"{DEMO_URL}/meldungen/{index}"
        item = FeedItem(source_id=sources[layer].id, external_id=str(index), canonical_url=url, url=url,
                        title=de, content_hash=uuid5(NAMESPACE_URL, url).hex, processed=True,
                        published_at=created, created_at=created)
        score = 0.95 - index * 0.1
        story = Story(first_seen=created, last_seen=created, score=score, confidence=0.8)
        signal = Signal(
            feed_item=item, story=story, source=sources[layer], headline_de=f"[Demo] {de}",
            headline_en=f"[Demo] {en}", summary_de="Fiktive Meldung für den lokalen Test.",
            summary_en="Fictional report for local testing.", signal_type=kind, authority=0.7,
            regional_relevance=1.0, novelty=0.9, consequence=0.8, forward_lag=0.7,
            score=score, judged_by="mock", judged_at=created, published_at=created, created_at=created,
            topics=[SignalTopic(topic_code=topic)],
            entity_links=[SignalEntity(entity=service if layer == "wohlfahrt" else county)],
        )
        session.add(signal)
        await session.flush()
        story.founding_signal_id = signal.id
        session.add(Judgement(signal_id=signal.id, question_id=question, direction=direction,
                              strength="moderate", weight=2, quote=de,
                              rationale_de="Fiktiver Beleg zur Demonstration der Auswertung.",
                              rationale_en="Fictional evidence for demonstrating the assessment.",
                              model="mock", created_at=created))
        demo_signals.append(signal)

    today = now.date()
    session.add_all([
        Edge(a_entity_id=county.id, b_entity_id=service.id, relation="coordination", origin="signal",
             signal_id=demo_signals[0].id, quote="Beispielkreis plant gemeinsame Leitstelle"),
        Event(slug="demo-runder-tisch", signal=demo_signals[0], kind="event",
              name="[Demo] Runder Tisch zur sozialen Versorgung", name_en="[Demo] Social services roundtable",
              start_date=today + timedelta(days=3), topic="koordination"),
        Event(slug="demo-foerderfrist", signal=demo_signals[1], kind="deadline",
              name="[Demo] Bewerbungsfrist für den Test-Fördertopf", name_en="[Demo] Sample grant deadline",
              deadline=today + timedelta(days=10), topic="foerderung"),
        Event(slug="demo-haushaltsplanung", signal=demo_signals[3], kind="window",
              name="[Demo] Beratungen zum Musterhaushalt", name_en="[Demo] Sample budget discussions",
              start_date=today - timedelta(days=2), end_date=today + timedelta(days=18), topic="haushalt"),
        SourceSuggestion(url=f"{DEMO_URL}/teilhabe", name="[Demo] Beispielportal Teilhabe",
                         layer="wohlfahrt", scope="landkreis", rationale_de="Fiktiver Vorschlag zum Testen.",
                         rationale_en="Fictional suggestion for testing.", method="page", status="pending",
                         model="mock", suggested_at=now, adopt_after=now + timedelta(days=7)),
    ])
    count = len(demo_signals)
    cycle = Cycle(id=DEMO_CYCLE, mode="mock", started_at=now - timedelta(minutes=10), finished_at=now,
                  items_fetched=count, items_new=count, extracted=count, signals=count, stories_new=count,
                  judged=count, judgements=count, edges_new=1)
    session.add(cycle)
    await session.flush()
    await trends.rebuild(session, today=today)

    for report_day in (today - timedelta(days=7), today):
        report = await write_report(session, today=report_day)
        if report is None:
            raise RuntimeError(f"Could not generate the demo report for {report_day}")
        report.cycle_id = cycle.id
    cycle.digest_ok = True
    await session.commit()


async def main() -> None:
    url = make_url(settings.database_url)
    if (url.host, url.port, url.database) not in {("localhost", 5441, "mhs"), ("127.0.0.1", 5441, "mhs")}:
        raise SystemExit("Demo data requires the local Docker database mhs on port 5441.")
    if settings.llm_enabled:
        raise SystemExit("Run with OPENROUTER_API_KEY= to generate the demo in mock mode.")
    async with engine().begin() as connection:
        # Keep the seed atomic even when the existing trend and report functions commit.
        async with AsyncSession(bind=connection, join_transaction_mode="create_savepoint",
                                expire_on_commit=False) as session:
            await session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": 0x4D485304})
            if await session.get(Cycle, DEMO_CYCLE):
                print("Demo data is already present.")
                return
            await seed(session, datetime.now(timezone.utc))
    print("Demo signals, judgements, calendar entries, network, source suggestion and reports loaded.")


if __name__ == "__main__":
    asyncio.run(main())
