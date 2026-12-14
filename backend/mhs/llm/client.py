"""Claude through OpenRouter, hardened against the two failure modes that bite in production.

1. Empty completions — a syntactically fine response with no text block. Not an
   exception, so the SDK's retry never sees it. Retried here, then failed over.
2. Refusals — HTTP 200 with stop_reason="refusal". Not worth retrying on the same
   model; go straight to the fallback.

The response shape is constrained with ``output_config.format`` (structured
outputs); assistant-turn prefill returns 400 on every current model.

The Anthropic SDK talks to OpenRouter's Anthropic-compatible Messages API, so requests and
responses keep Anthropic's shape; only the base URL, the key and the model slugs differ.
"""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from anthropic import APIStatusError, AsyncAnthropic, AuthenticationError, RateLimitError

from mhs.config import settings

log = logging.getLogger(__name__)


class LLMUnavailable(RuntimeError):
    """No API key configured. Callers degrade to the mock path."""


class LLMEmptyCompletion(RuntimeError):
    """No usable text after every retry and the fallback."""


class LLMAuthError(RuntimeError):
    """The key is rejected or can no longer pay. Not retryable, not per-item: the whole batch must stop."""


class LLMRequestError(RuntimeError):
    """HTTP 400: the request shape is wrong (schema, params). A bug, not an item —
    the whole batch must stop rather than fail once per item."""


_client: AsyncAnthropic | None = None

# OpenRouter serves Claude through several providers, and only Anthropic's own API honours
# output_config (structured outputs) and runs the web-search tool. Unpinned, 3 of 4 source-scout
# calls on 2026-11-25 came back as fenced prose with an invented schema and no search results;
# pinned, 4 of 4 were correct. Every call passes this as extra_body.
OPENROUTER_ROUTING: dict[str, Any] = {"provider": {"order": ["anthropic"], "allow_fallbacks": False}}


def client() -> AsyncAnthropic:
    global _client
    if not settings.llm_enabled:
        raise LLMUnavailable("OPENROUTER_API_KEY is not set")
    if _client is None:
        # OpenRouter takes the key as a bearer token. Passed explicitly, it also keeps the SDK from
        # reading an ANTHROPIC_API_KEY left in the environment and sending that along.
        _client = AsyncAnthropic(base_url=settings.openrouter_base_url, auth_token=settings.openrouter_api_key,
                                 max_retries=3, default_headers={"X-OpenRouter-Title": "Horizont-Scanner Landkreis Miesbach"})
    return _client


def out_of_credit(exc: APIStatusError) -> bool:
    """OpenRouter will refuse every later call too: 402 is no credit left, and a 403 naming a
    limit_source is a spent key or workspace budget. A plain 403 is one input flagged by moderation."""
    if exc.status_code == 402:
        return True
    error = exc.body.get("error") if isinstance(exc.body, dict) else None
    metadata = error.get("metadata") if isinstance(error, dict) else None
    return exc.status_code == 403 and isinstance(metadata, dict) and bool(metadata.get("limit_source"))


def _first_text(message: Any) -> str | None:
    for block in getattr(message, "content", []) or []:
        if getattr(block, "type", None) == "text":
            text = (block.text or "").strip()
            if text:
                return text
    return None


async def complete_json(
    *,
    model: str,
    system: list[dict] | str,
    user: str,
    schema: dict,
    max_tokens: int = 4096,
    fallback_model: str | None = None,
    attempts: int = 3,
    effort: str | None = None,
) -> dict:
    output_config: dict[str, Any] = {"format": {"type": "json_schema", "schema": schema}}
    if effort:
        output_config["effort"] = effort
    models = [model] + ([fallback_model] if fallback_model else [])
    last_error: Exception | None = None

    for candidate in models:
        for attempt in range(1, attempts + 1):
            try:
                message = await client().messages.create(
                    model=candidate,
                    max_tokens=max_tokens,
                    system=system,
                    messages=[{"role": "user", "content": user}],
                    output_config=output_config,
                    extra_body=OPENROUTER_ROUTING,
                )
            except AuthenticationError as exc:
                raise LLMAuthError(str(exc)) from exc
            except RateLimitError as exc:
                last_error = exc
                await asyncio.sleep(min(2**attempt, 30))
                continue
            except APIStatusError as exc:
                last_error = exc
                if exc.status_code == 400:
                    raise LLMRequestError(str(exc)) from exc
                if out_of_credit(exc):
                    raise LLMAuthError(str(exc)) from exc
                if exc.status_code and exc.status_code < 500:
                    break  # other 4xx do not become valid by being re-sent
                await asyncio.sleep(min(2**attempt, 30))
                continue

            if getattr(message, "stop_reason", None) == "refusal":
                log.warning("model %s refused; moving to fallback", candidate)
                last_error = LLMEmptyCompletion(f"{candidate} refused")
                break

            text = _first_text(message)
            if text is None:
                log.warning("empty completion from %s (attempt %d/%d)", candidate, attempt, attempts)
                last_error = LLMEmptyCompletion(f"{candidate} returned no text")
                continue
            try:
                return json.loads(text)
            except json.JSONDecodeError as exc:
                last_error = exc
                log.warning("unparseable JSON from %s (attempt %d): %s", candidate, attempt, exc)
                continue

    raise LLMEmptyCompletion(str(last_error) if last_error else "no completion")
