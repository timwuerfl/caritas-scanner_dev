"""Sources a reader adds by hand: POST /api/sources (a URL), POST /api/sources/upload (a PDF),
/api/documents. Mounted on a bare app, like the suggestions tests. Each test names the wrong
implementation it guards against where there is a plausible one."""
import io
from datetime import datetime, timezone

import httpx
import pytest
import respx
from fastapi import FastAPI
from httpx import ASGITransport
from pypdf import PdfReader, PdfWriter
from sqlalchemy import select
from sqlalchemy.orm import undefer

from mhs.api import auth, sources
from mhs.collect.pdf import pdf_extract
from mhs.config import settings
from mhs.db.engine import get_session
from mhs.db.models import Document, FeedItem, Signal, Source
from mhs.entities import load_seed
from mhs.extract import prompt
from mhs.extract.run import extract_pending
from mhs.suggest import net
from scripts.load_sources import prune_sources, upsert_entities
from test_extract_run import DATA, _live_payload
from test_pdf import _build_pdf

PAGE = "".join(
    f'<li class="news-item"><a href="https://weyarn.test/aktuelles/m-{i}">Gemeinderat Weyarn berät Meldung Nummer {i}</a></li>'
    for i in range(3)
).join(["<html><body><ul>", "</ul></body></html>"]).encode()
TEXT = ("Der Sozialbeirat des Landkreises Miesbach beschließt eine gemeinsame Koordination der Pflege "
        "und richtet dafür eine Geschäftsstelle im Landratsamt Miesbach ein.")
PDF = _build_pdf(TEXT)


@pytest.fixture(autouse=True)
def public_dns(monkeypatch):
    monkeypatch.setattr(net, "_resolve", lambda host: ["93.184.216.34"])


@pytest.fixture
async def client(db_session):
    app = FastAPI()
    app.include_router(auth.router, prefix="/api")
    app.include_router(sources.router, prefix="/api")

    async def _session():
        yield db_session

    app.dependency_overrides[get_session] = _session
    async with httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        r = await c.post("/api/login", json={"password": settings.app_password})
        assert r.status_code == 200
        yield c


def _upload(client, data=PDF, **params):
    params = {"layer": "landkreis", "filename": "sozialbeirat.pdf", **params}
    return client.post("/api/sources/upload", params=params, content=data,
                       headers={"content-type": "application/pdf"})


async def test_adding_needs_a_session(db_session):
    app = FastAPI()
    app.include_router(sources.router, prefix="/api")
    async with httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        assert (await c.post("/api/sources", json={"url": "https://a.test/x", "name": "A", "layer": "medien"})).status_code == 401
        assert (await c.post("/api/sources/upload", params={"layer": "medien"}, content=PDF)).status_code == 401
        assert (await c.get("/api/documents")).status_code == 401
        assert (await c.get("/api/documents/00000000-0000-0000-0000-000000000000/file")).status_code == 401


# --- a pasted URL ------------------------------------------------------------------------------

@respx.mock
async def test_a_verified_url_becomes_a_collected_manual_source(client, db_session):
    respx.get("https://weyarn.test/aktuelles").respond(200, content=PAGE, headers={"content-type": "text/html"})
    respx.route().respond(404)
    r = await client.post("/api/sources", json={"url": "https://weyarn.test/aktuelles", "name": "Gemeinde Weyarn",
                                                "layer": "gemeinden"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["slug"] == "manuell-gemeinde-weyarn" and body["origin"] == "manual"
    assert body["method"] == "page" and body["collect"] is True and body["items_at_check"] == 3
    src = (await db_session.execute(select(Source))).scalar_one()
    assert (src.layer, src.scope, src.authority, src.status) == ("gemeinden", "gemeinde", "medium", "active")


@respx.mock
async def test_a_url_that_does_not_verify_is_422_with_the_reason_and_stores_nothing(client, db_session):
    # Wrong: storing whatever was pasted, so a dead or empty page fails every cycle from then on.
    respx.get("https://weyarn.test/aktuelles").respond(503)
    r = await client.post("/api/sources", json={"url": "https://weyarn.test/aktuelles", "name": "Weyarn", "layer": "gemeinden"})
    assert r.status_code == 422 and "503" in r.json()["detail"]
    assert (await db_session.execute(select(Source))).first() is None


@respx.mock
async def test_a_url_that_is_already_a_source_is_409_without_a_fetch(client, db_session):
    db_session.add(Source(slug="lk", name="LK", layer="landkreis", authority="high", scope="landkreis", method="rss",
                          url="https://www.lk.test/rss/"))
    await db_session.commit()
    r = await client.post("/api/sources", json={"url": "http://lk.test/rss", "name": "Landkreis", "layer": "landkreis"})
    assert r.status_code == 409 and "lk" in r.json()["detail"]
    assert not respx.calls


async def test_a_private_address_is_refused(client, db_session, monkeypatch):
    # Wrong: fetching a pasted URL unguarded, next to the database (http://10.0.0.5/admin).
    monkeypatch.setattr(net, "_resolve", lambda host: ["10.0.0.5"])
    r = await client.post("/api/sources", json={"url": "https://intern.test/x", "name": "Intern", "layer": "medien"})
    assert r.status_code == 422
    assert (await db_session.execute(select(Source))).first() is None


@respx.mock
async def test_a_url_that_is_a_pdf_is_refused_as_a_source(client):
    # A single PDF has no stream of items to collect; it belongs in the upload field.
    respx.get("https://lk.test/bericht.pdf").respond(200, content=PDF, headers={"content-type": "application/pdf"})
    r = await client.post("/api/sources", json={"url": "https://lk.test/bericht.pdf", "name": "Bericht", "layer": "landkreis"})
    assert r.status_code == 422 and "PDF" in r.json()["detail"]


async def test_an_unknown_layer_is_422(client):
    r = await client.post("/api/sources", json={"url": "https://a.test/x", "name": "A", "layer": "rathaus"})
    assert r.status_code == 422
    assert (await _upload(client, layer="rathaus")).status_code == 422


# --- an uploaded PDF ---------------------------------------------------------------------------

async def test_upload_stores_the_file_and_queues_its_text(client, db_session):
    r = await _upload(client, title="Protokoll Sozialbeirat")
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["title"] == "Protokoll Sozialbeirat" and body["filename"] == "sozialbeirat.pdf"
    assert body["status"] == "pending" and body["signal_id"] is None
    assert (body["pages"], body["pages_read"], body["truncated"]) == (1, 1, False)
    assert body["source_slug"] == "manuell-upload-landkreis"

    doc = (await db_session.execute(select(Document).options(undefer(Document.content)))).scalar_one()
    assert doc.content == PDF and doc.size_bytes == len(PDF)
    assert doc.pdf_created_at == datetime(2026, 10, 12, 14, 5, tzinfo=timezone.utc)
    src = (await db_session.execute(select(Source))).scalar_one()
    # Distinguishable as a manual upload, and never fetched by the collector.
    assert (src.method, src.origin, src.collect) == ("upload", "manual", False)
    item = (await db_session.execute(select(FeedItem))).scalar_one()
    assert item.processed is False and item.published_at is None and "Sozialbeirat" in item.summary
    assert item.url == body["url"] == f"/api/documents/{doc.id}/file"

    f = await client.get(body["url"])
    assert f.status_code == 200 and f.content == PDF and f.headers["content-type"] == "application/pdf"
    listed = (await client.get("/api/documents")).json()
    assert [d["id"] for d in listed] == [body["id"]]


async def test_the_title_defaults_to_the_file_name(client):
    assert (await _upload(client, filename="C:\\Ablage\\Kreistag 2026.pdf")).json()["title"] == "Kreistag 2026"


async def test_the_same_file_twice_is_409_and_a_second_file_shares_the_layers_source(client, db_session):
    assert (await _upload(client)).status_code == 201
    assert (await _upload(client, filename="kopie.pdf")).status_code == 409
    assert (await _upload(client, _build_pdf(TEXT + " Zweite Fassung."))).status_code == 201
    assert len((await db_session.execute(select(Source))).scalars().all()) == 1
    assert len((await db_session.execute(select(Document))).scalars().all()) == 2


async def test_what_is_not_a_readable_pdf_is_422_and_stores_nothing(client, db_session):
    assert (await _upload(client, b"<html>kein PDF</html>")).status_code == 422
    # A scan without a text layer: a valid PDF the scanner could not quote from.
    scan = await _upload(client, _build_pdf(""))
    assert scan.status_code == 422 and "Text" in scan.json()["detail"]
    assert (await _upload(client, b"%PDF-1.4 kaputt")).status_code == 422
    assert (await db_session.execute(select(Document))).first() is None
    assert (await db_session.execute(select(FeedItem))).first() is None


async def test_a_file_over_the_size_limit_is_413(client, db_session, monkeypatch):
    monkeypatch.setattr(settings, "max_pdf_bytes", 200)
    assert (await _upload(client)).status_code == 413
    assert (await db_session.execute(select(Document))).first() is None


async def test_text_beyond_the_limit_is_cut_and_reported(client, db_session, monkeypatch):
    # Wrong: cutting silently, so a reader believes the whole document was read.
    monkeypatch.setattr(settings, "max_pdf_chars", 100)
    body = (await _upload(client)).json()
    assert body["truncated"] is True and body["chars"] == 100
    assert len((await db_session.execute(select(FeedItem))).scalar_one().summary) == 100


def test_pages_beyond_the_limit_are_not_read_and_reported():
    writer = PdfWriter()
    for _ in range(3):
        writer.add_page(PdfReader(io.BytesIO(PDF)).pages[0])
    out = io.BytesIO()
    writer.write(out)
    found = pdf_extract(out.getvalue(), max_pages=2, max_chars=20_000)
    assert (found.pages, found.pages_read, found.truncated) == (3, 2, True)
    assert found.text.count("Sozialbeirat") == 2


async def test_an_uploaded_document_with_an_old_date_is_a_signal_dated_when_added(client, db_session, monkeypatch):
    # Wrong: the archive rule throws a deliberately uploaded 2023 report away, or it is dated
    # 2023 and never shows among this week's signals.
    from mhs.extract import run as extract_run
    from mhs.extract.schema import from_payload

    await upsert_entities(db_session, load_seed(DATA / "entities.yaml"))
    body = (await _upload(client)).json()
    monkeypatch.setattr(settings, "openrouter_api_key", "sk-test")

    async def fake_live(item, source):
        return from_payload(_live_payload(item_date="2023-12-10"))

    monkeypatch.setattr(extract_run, "_extract_live", fake_live)
    stats = await extract_pending(db_session)
    assert stats.signals == 1 and stats.discarded == 0
    sig = (await db_session.execute(select(Signal))).scalar_one()
    item = (await db_session.execute(select(FeedItem))).scalar_one()
    assert sig.published_at == item.created_at
    listed = (await client.get("/api/documents")).json()[0]
    assert listed["status"] == "signal" and listed["signal_id"] == str(sig.id) and listed["id"] == body["id"]


async def test_an_uploaded_document_reaches_extraction_whole(client, db_session, monkeypatch):
    # Wrong: the 6000-character cut for web items applied to a 20,000-character document.
    long_text = " ".join(f"Absatz {i} zur Pflegekoordination im Landkreis Miesbach." for i in range(200))
    assert len(long_text) > 6000
    await _upload(client, _build_pdf(long_text))
    item = (await db_session.execute(select(FeedItem))).scalar_one()
    src = (await db_session.execute(select(Source))).scalar_one()
    assert "Absatz 199" in prompt.user_message(item, src)


async def test_catalogue_reload_keeps_manual_sources(client, db_session):
    # Wrong: pruning everything that is not a suggestion, so the next deploy deletes a source
    # added by hand before it has collected anything.
    await _upload(client)
    db_session.add(Source(slug="manuell-weyarn", name="Weyarn", layer="gemeinden", authority="medium",
                          scope="gemeinde", method="page", url="https://weyarn.test/a", origin="manual", collect=True))
    await db_session.commit()
    assert await prune_sources(db_session, keep_slugs=set()) == 0
    slugs = set((await db_session.execute(select(Source.slug))).scalars())
    assert slugs == {"manuell-weyarn", "manuell-upload-landkreis"}
