"""Sources a reader adds by hand: a pasted URL, or an uploaded PDF.

A URL goes through the same live verification as a scout suggestion (feed, feed
autodiscovery, list page; public hosts only) and becomes a collected Source at once, with
origin "manual". A PDF is a single document, not a stream: the file is stored in the
database, and its text becomes one feed item under the layer's "Manuelle Uploads" source
(method "upload", never collected), which the next cycle extracts like any collected PDF."""
from __future__ import annotations

import asyncio
import hashlib
from dataclasses import dataclass

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from mhs import vocab
from mhs.collect.canonical import content_hash
from mhs.collect.pdf import pdf_extract
from mhs.config import settings
from mhs.db.models import Document, FeedItem, Source
from mhs.suggest.adopt import existing_source, unique_slug
from mhs.suggest.net import maybe_client
from mhs.suggest.validate import canonical, verify_candidate

ORIGIN = "manual"
SLUG_PREFIX = "manuell-"
UPLOAD_METHOD = "upload"
# Less text than this is a scan without a text layer, or an empty file.
MIN_PDF_CHARS = 80
# Where a source of a layer usually sits; a caller may say otherwise.
DEFAULT_SCOPE = {
    "gemeinden": "gemeinde", "landkreis": "landkreis", "wohlfahrt": "landkreis", "kirche": "landkreis",
    "bezirk": "bezirk", "freistaat": "land", "bund": "bund", "medien": "landkreis", "vergleich": "extern",
}


class ManualSourceError(ValueError):
    """The request cannot become a source; the message says why, in German (shown in the UI)."""


class DuplicateSource(ManualSourceError):
    def __init__(self, slug: str):
        super().__init__(f"bereits als Quelle erfasst: {slug}")
        self.slug = slug


class DuplicateDocument(ManualSourceError):
    def __init__(self, document_id):
        super().__init__("dieses Dokument wurde bereits hochgeladen")
        self.document_id = document_id


@dataclass
class Placement:
    layer: str
    scope: str
    authority: str


def placement(layer: str, scope: str | None = None, authority: str | None = None) -> Placement:
    if layer not in vocab.LAYERS:
        raise ManualSourceError(f"unbekannte Ebene: {layer}")
    scope = scope or DEFAULT_SCOPE[layer]
    if scope not in vocab.SCOPES:
        raise ManualSourceError(f"unbekannter Geltungsbereich: {scope}")
    authority = authority or "medium"
    if authority not in vocab.AUTHORITY_WEIGHTS:
        raise ManualSourceError(f"unbekannte Autorität: {authority}")
    return Placement(layer, scope, authority)


async def add_url_source(session: AsyncSession, http: httpx.AsyncClient | None, *, url: str, name: str,
                         layer: str, scope: str | None = None, authority: str | None = None) -> Source:
    """Verify the URL live and store it as a collected source. Raises ManualSourceError with the
    reason when it does not verify, DuplicateSource when it is already a source."""
    where = placement(layer, scope, authority)
    name = " ".join(name.split())
    if len(name) < 2:
        raise ManualSourceError("bitte einen Namen für die Quelle angeben")
    url = canonical(url.strip())
    dup = await existing_source(session, [url])
    if dup is not None:
        raise DuplicateSource(dup.slug)
    async with maybe_client(http) as client:
        verdict = await verify_candidate(client, url)
    if not verdict.ok:
        raise ManualSourceError(verdict.reason or "die Adresse ließ sich nicht prüfen")
    dup = await existing_source(session, [url, verdict.url])
    if dup is not None:
        raise DuplicateSource(dup.slug)
    src = Source(
        slug=await unique_slug(session, name, SLUG_PREFIX), name=name[:300], layer=where.layer,
        authority=where.authority, scope=where.scope, places=[], language="de", method=verdict.method,
        url=verdict.url, homepage=url, priority="thematic", brief_ref="manuell", collect=True,
        status="active", items_at_check=verdict.items, origin=ORIGIN,
    )
    session.add(src)
    await session.commit()
    return src


async def _upload_source(session: AsyncSession, where: Placement) -> Source:
    slug = f"{SLUG_PREFIX}upload-{where.layer}"
    src = (await session.execute(select(Source).where(Source.slug == slug))).scalar_one_or_none()
    if src is None:
        src = Source(
            slug=slug, name=f"Manuelle Uploads: {vocab.LAYERS[where.layer].de}", layer=where.layer,
            authority=where.authority, scope=where.scope, places=[], language="de", method=UPLOAD_METHOD,
            priority="thematic", brief_ref="manuell", collect=False, status="active", origin=ORIGIN,
            not_collected_reason="Von Hand hochgeladene Dokumente; kein automatischer Abruf",
        )
        session.add(src)
        await session.flush()
    return src


def document_path(document_id) -> str:
    return f"/api/documents/{document_id}/file"


async def add_pdf(session: AsyncSession, data: bytes, *, filename: str, layer: str,
                  title: str | None = None) -> Document:
    """Store the PDF and queue its text for the next cycle. Raises ManualSourceError when the
    file is not a readable PDF, DuplicateDocument when the same file is already stored."""
    where = placement(layer)
    if b"%PDF-" not in data[:1024]:
        raise ManualSourceError("die Datei ist kein PDF")
    digest = hashlib.sha256(data).hexdigest()
    known = (await session.execute(select(Document.id).where(Document.sha256 == digest))).scalar_one_or_none()
    if known is not None:
        raise DuplicateDocument(known)
    try:
        found = await asyncio.to_thread(pdf_extract, data, settings.max_pdf_pages, settings.max_pdf_chars)
    except Exception as exc:  # noqa: BLE001 — pypdf raises many types on a damaged file
        raise ManualSourceError("das PDF ließ sich nicht lesen") from exc
    if len(found.text) < MIN_PDF_CHARS:
        raise ManualSourceError("im PDF steht kein lesbarer Text (vermutlich ein Scan ohne Textebene)")

    filename = (filename or "dokument.pdf").replace("\\", "/").rsplit("/", 1)[-1][:300] or "dokument.pdf"
    stem = filename.rsplit(".", 1)[0] if filename.lower().endswith(".pdf") else filename
    title = (" ".join((title or "").split()) or stem)[:300]

    source = await _upload_source(session, where)
    doc = Document(
        source_id=source.id, title=title, filename=filename, sha256=digest, size_bytes=len(data),
        pages=found.pages, pages_read=found.pages_read, chars=len(found.text), truncated=found.truncated,
        pdf_created_at=found.created, content=data,
    )
    session.add(doc)
    await session.flush()
    item = FeedItem(
        source_id=source.id, external_id=digest, title=title, summary=found.text,
        url=document_path(doc.id), canonical_url=f"upload://{digest}",
        content_hash=content_hash(title, found.text),
        # No published_at: the signal is dated when the document was added (mhs.extract.run).
    )
    session.add(item)
    await session.flush()
    doc.feed_item_id = item.id
    await session.commit()
    return doc
