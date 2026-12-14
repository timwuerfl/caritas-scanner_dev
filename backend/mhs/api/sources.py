"""/api/sources (POST) and /api/documents — sources a reader adds by hand.

  POST /api/sources           {"url", "name", "layer", "scope"?, "authority"?}  a website or feed
  POST /api/sources/upload    the PDF as the request body, ?layer=…&title=…&filename=…
  GET  /api/documents         the uploaded PDFs and what became of each
  GET  /api/documents/{id}/file   the stored file

The upload takes the raw file as its body rather than a multipart form, so it needs no form
parser and a script can send it with one `curl --data-binary @file.pdf`. Behind the session
cookie like every other route."""
from __future__ import annotations

from datetime import datetime
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload, undefer

from mhs.api.auth import require_session
from mhs.api.serializers import source_out
from mhs.config import settings
from mhs.db.engine import get_session
from mhs.db.models import Document, Signal
from mhs.sources import manual

router = APIRouter(dependencies=[Depends(require_session)])


class SourceIn(BaseModel):
    url: str = Field(min_length=8, max_length=2048)
    name: str = Field(min_length=2, max_length=300)
    layer: str
    scope: str | None = None
    authority: str | None = None


class DocumentOut(BaseModel):
    id: UUID
    title: str
    filename: str
    layer: str
    source_slug: str
    url: str
    size_bytes: int
    pages: int
    pages_read: int
    chars: int
    truncated: bool
    pdf_created_at: datetime | None
    uploaded_at: datetime
    # pending (waits for the next cycle) | signal | discarded (extraction found no signal in it)
    status: str
    signal_id: UUID | None


def _document_out(doc: Document, signal_id: UUID | None) -> DocumentOut:
    item = doc.feed_item
    status = "signal" if signal_id else "discarded" if item is not None and item.processed else "pending"
    return DocumentOut(
        id=doc.id, title=doc.title, filename=doc.filename, layer=doc.source.layer, source_slug=doc.source.slug,
        url=manual.document_path(doc.id), size_bytes=doc.size_bytes, pages=doc.pages, pages_read=doc.pages_read,
        chars=doc.chars, truncated=doc.truncated, pdf_created_at=doc.pdf_created_at, uploaded_at=doc.uploaded_at,
        status=status, signal_id=signal_id,
    )


async def _load(session: AsyncSession, document_id: UUID | None = None) -> list[DocumentOut]:
    stmt = (select(Document, Signal.id)
            .outerjoin(Signal, Signal.feed_item_id == Document.feed_item_id)
            .options(selectinload(Document.source), selectinload(Document.feed_item))
            .order_by(Document.uploaded_at.desc()))
    if document_id is not None:
        stmt = stmt.where(Document.id == document_id)
    return [_document_out(doc, signal_id) for doc, signal_id in (await session.execute(stmt)).all()]


@router.post("/sources", status_code=201)
async def add_source(body: SourceIn, session: AsyncSession = Depends(get_session)) -> dict:
    try:
        src = await manual.add_url_source(session, None, url=body.url, name=body.name, layer=body.layer,
                                          scope=body.scope, authority=body.authority)
    except manual.DuplicateSource as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except manual.ManualSourceError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return source_out(src)


async def _body(request: Request, limit: int) -> bytes:
    """The request body, abandoned as soon as it is known to exceed the limit."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > limit:
        raise HTTPException(status_code=413, detail=f"die Datei ist größer als {limit // 1_000_000} MB")
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > limit:
            raise HTTPException(status_code=413, detail=f"die Datei ist größer als {limit // 1_000_000} MB")
        chunks.append(chunk)
    return b"".join(chunks)


@router.post("/sources/upload", status_code=201, response_model=DocumentOut)
async def upload_pdf(request: Request, layer: str, title: str | None = Query(None, max_length=300),
                     filename: str = Query("dokument.pdf", max_length=300),
                     session: AsyncSession = Depends(get_session)) -> DocumentOut:
    data = await _body(request, settings.max_pdf_bytes)
    try:
        doc = await manual.add_pdf(session, data, filename=filename, layer=layer, title=title)
    except manual.DuplicateDocument as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except manual.ManualSourceError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return (await _load(session, doc.id))[0]


@router.get("/documents", response_model=list[DocumentOut])
async def list_documents(session: AsyncSession = Depends(get_session)) -> list[DocumentOut]:
    return await _load(session)


@router.get("/documents/{document_id}/file")
async def document_file(document_id: str, session: AsyncSession = Depends(get_session)) -> Response:
    try:
        key = UUID(document_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="document not found") from exc
    doc = (await session.execute(
        select(Document).options(undefer(Document.content)).where(Document.id == key))).scalar_one_or_none()
    if doc is None:
        raise HTTPException(status_code=404, detail="document not found")
    ascii_name = doc.filename.encode("ascii", "ignore").decode().replace('"', "") or "dokument.pdf"
    return Response(content=doc.content, media_type="application/pdf", headers={
        "Content-Disposition": f"inline; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(doc.filename)}",
        "X-Content-Type-Options": "nosniff",
    })
