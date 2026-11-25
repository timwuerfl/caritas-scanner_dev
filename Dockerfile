# ---- frontend build ----------------------------------------------------------
FROM node:22-slim AS frontend
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
# vite.config.ts writes to ../backend/static → /build/backend/static
RUN npm run build

# ---- runtime -----------------------------------------------------------------
FROM python:3.12-slim
WORKDIR /app

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    # fastembed caches ONNX weights here; baked into the image so the first
    # cycle after a deploy does not spend a minute downloading them.
    HF_HOME=/app/.cache/huggingface \
    DATA_DIR=/data

COPY backend/pyproject.toml ./
# Pinned to the versions the test suite passes on (2026-10-23), so a rebuild installs what was
# tested (selectolax 1.0, for one, dropped the parser backend the collector uses).
RUN pip install --no-cache-dir fastapi==0.143.1 "uvicorn[standard]==0.54.0" "sqlalchemy[asyncio]==2.1.4" \
      greenlet==3.5.6 asyncpg==0.32.0 alembic==1.20.0 pgvector==0.5.1 pydantic==2.14.1 pydantic-settings==2.16.0 \
      httpx==0.28.1 feedparser==6.0.14 selectolax==0.4.13 PyYAML==6.0.3 anthropic==1.14.0 fastembed==0.9.0 \
      numpy==2.5.4 APScheduler==3.11.3 itsdangerous==2.2.0 python-dateutil==2.9.0.post0 pypdf==6.20.1 fonttools==4.67.0

COPY backend/ ./
COPY data/ /data/
COPY --from=frontend /build/backend/static ./static

# Warm the embedding model into the image layer rather than the first request.
RUN python -c "from fastembed import TextEmbedding; TextEmbedding(model_name='sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2')"

EXPOSE 8000
# scripts/start.sh: migrations + idempotent source load, then uvicorn on ${PORT} (Railway injects it).
CMD ["sh", "scripts/start.sh"]
