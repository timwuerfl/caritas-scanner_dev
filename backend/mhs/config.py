"""Settings. Everything that differs between laptop and Railway lives here."""
from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_ANTHROPIC_ID = re.compile(r"claude-([a-z]+)-(\d+)(?:-(\d+))?")


def openrouter_model(model: str) -> str:
    """An Anthropic model id as OpenRouter names it: claude-haiku-5-5 → anthropic/claude-haiku-5.5.
    Ids from before the move to OpenRouter (2026-10-23) can still arrive from env vars; anything
    else passes unchanged."""
    m = _ANTHROPIC_ID.fullmatch(model.strip())
    if m is None:
        return model
    family, major, minor = m.groups()
    return f"anthropic/claude-{family}-{major}" + (f".{minor}" if minor else "")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # --- database -----------------------------------------------------------
    database_url: str = "postgresql+asyncpg://mhs:mhs@localhost:5441/mhs"

    # --- models -------------------------------------------------------------
    # Claude through OpenRouter's Anthropic-compatible Messages API ({base}/v1/messages), so
    # structured outputs, prompt caching and the web-search tool work as they did against
    # Anthropic directly. The same models as before (verified there 2026-10-14), under their
    # OpenRouter slugs: verified 2026-10-23 against openrouter.ai/api/v1/models plus one
    # structured-output call each. Re-check before changing: `.venv/bin/python scripts/check_models.py`.
    openrouter_api_key: str | None = None
    openrouter_base_url: str = "https://openrouter.ai/api"
    # One call per feed item, so price dominates here.
    extraction_model: str = "anthropic/claude-haiku-5.5"  # verified 2026-10-23
    # Batches of signals against the 15 questions; over-inclusion is the failure to avoid.
    judge_model: str = "anthropic/claude-sonnet-5.5"  # verified 2026-10-23
    # One call per week (the Lagebericht), and the thing the reader actually reads.
    digest_model: str = "anthropic/claude-opus-5.5"  # verified 2026-10-23
    digest_fallback_model: str = "anthropic/claude-sonnet-5.5"  # verified 2026-10-23
    # Guards a runaway bill on a bad feed day (and the 60-day first backfill).
    max_extractions_per_cycle: int = 600
    extraction_concurrency: int = 8

    # --- judge (the 15 monitoring questions) ---------------------------------
    judge_batch_size: int = 10
    # Founders below this regional relevance are not judged (vergleich/bund/freistaat excepted).
    judge_min_relevance: float = 0.3

    # --- weekly report (Lagebericht) -----------------------------------------
    report_weekday: str = "thu"
    report_hour_local: int = 18
    report_timezone: str = "Europe/Berlin"

    # --- self-updating sources (weekly suggestions) ---------------------------
    # Anthropic's server web-search tool, passed through OpenRouter (native search, $0.01 a search).
    # Verified live 2026-10-23: anthropic/claude-sonnet-5.5 + web_search_20260209 + output_config
    # json_schema in one call (scripts/check_models.py --suggest). Proposals are verified by fetching
    # them; a pending suggestion is re-verified and adopted after suggest_adopt_after_days unless declined.
    suggest_model: str = "anthropic/claude-sonnet-5.5"  # verified 2026-10-23
    suggest_web_search_tool: str = "web_search_20260209"  # verified 2026-10-23
    suggest_max_candidates: int = 8
    suggest_web_search_max_uses: int = 8
    suggest_adopt_after_days: int = 7
    suggest_weekday: str = "mon"
    suggest_hour_local: int = 6  # report_timezone (Europe/Berlin)

    # --- analysis -----------------------------------------------------------
    embedding_model: str = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    # Cosine distance under which two signals are the same story from different
    # outlets. Derived from this corpus (scripts/derive_threshold.py); the
    # default is a starting point, not an inheritance from another project.
    story_threshold: float = 0.22
    story_window_days: int = 14

    # --- collection ---------------------------------------------------------
    feed_timeout_seconds: float = 20.0
    feed_concurrency: int = 12
    # Quarantined after this many consecutive failures; never deleted.
    max_consecutive_failures: int = 5
    # A list page is a snapshot, not a stream; the first N links in document order are
    # the newest on every site checked. Caps what a nav-heavy page can inject per cycle.
    max_page_items: int = 40
    # Items published earlier than this on first sight are archive, not news. Undated
    # items (list pages) are kept — a missing date is not evidence of age.
    max_item_age_days: int = 60
    user_agent: str = "Mozilla/5.0 (compatible; MiesbachScanner/0.1; +https://pharosfutures.com)"
    # method=query: Google News RSS search; {q} is the URL-encoded query.
    query_url_template: str = "https://news.google.com/rss/search?q={q}+when:60d&hl=de&gl=DE&ceid=DE:de"
    # method=pdf: new PDFs per source per cycle, and how much of each is read.
    max_pdfs_per_source: int = 5
    max_pdf_bytes: int = 15_000_000
    max_pdf_pages: int = 12
    max_pdf_chars: int = 20_000
    # method=diff: the added/removed lines handed to extraction.
    max_diff_chars: int = 6000

    # --- data ---------------------------------------------------------------
    # Repo-relative by default; the Docker image sets DATA_DIR=/data.
    data_dir: str | None = None

    def resolved_data_dir(self) -> Path:
        if self.data_dir:
            return Path(self.data_dir)
        return Path(__file__).resolve().parents[2] / "data"

    # --- app ----------------------------------------------------------------
    app_password: str = "change-me"  # production sets APP_PASSWORD
    secret_key: str = "dev-only-change-me"
    session_max_age_seconds: int = 60 * 60 * 24 * 7
    cycle_hour_utc: int = 5
    scheduler_enabled: bool = True
    environment: str = "development"

    @field_validator("extraction_model", "judge_model", "digest_model", "digest_fallback_model", "suggest_model")
    @classmethod
    def _openrouter_slug(cls, v: str) -> str:
        return openrouter_model(v)

    @property
    def llm_enabled(self) -> bool:
        return bool(self.openrouter_api_key)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
