"""Claude goes through OpenRouter's Anthropic-compatible Messages API. These guard the parts a plausible
wrong port gets wrong: the key sent the Anthropic way, an ANTHROPIC_API_KEY from the environment sent
along, old model ids reaching OpenRouter unconverted, and OpenRouter's billing errors treated per item."""
from types import SimpleNamespace

import anthropic
import httpx
import pytest

from mhs.config import Settings, openrouter_model, settings
from mhs.llm import client as llm


def test_the_client_sends_the_openrouter_key_as_a_bearer_token_and_nothing_else(monkeypatch):
    # Wrong: api_key=... (sent as x-api-key, which OpenRouter does not read), or a client that falls back to
    # ANTHROPIC_API_KEY from the environment and hands an Anthropic key to a third party.
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-left-over")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://api.anthropic.com")
    monkeypatch.setattr(settings, "openrouter_api_key", "sk-or-test")
    monkeypatch.setattr(llm, "_client", None)
    c = llm.client()
    assert str(c.base_url).rstrip("/") == "https://openrouter.ai/api"
    assert c.auth_headers == {"Authorization": "Bearer sk-or-test"}


def test_without_a_key_there_is_no_client(monkeypatch):
    monkeypatch.setattr(llm, "_client", None)
    with pytest.raises(llm.LLMUnavailable, match="OPENROUTER_API_KEY"):
        llm.client()


@pytest.mark.parametrize("old, new", [
    ("claude-haiku-5-5", "anthropic/claude-haiku-5.5"),
    ("claude-sonnet-5-5", "anthropic/claude-sonnet-5.5"),
    ("claude-opus-5-5", "anthropic/claude-opus-5.5"),
    ("claude-fable-5-1", "anthropic/claude-fable-5.1"),
    ("claude-opus-5", "anthropic/claude-opus-5"),
    ("anthropic/claude-haiku-5.5", "anthropic/claude-haiku-5.5"),
    ("openai/gpt-6.1", "openai/gpt-6.1"),
    ("claude-haiku-4-5-20251001", "claude-haiku-4-5-20251001"),  # dated ids are not guessed at
])
def test_anthropic_ids_become_openrouter_slugs(old, new):
    assert openrouter_model(old) == new


def test_a_model_set_in_the_environment_with_the_old_id_still_works(monkeypatch):
    monkeypatch.setenv("JUDGE_MODEL", "claude-sonnet-5-5")
    monkeypatch.setenv("SUGGEST_MODEL", "claude-opus-5-5")
    s = Settings(_env_file=None)
    assert (s.judge_model, s.suggest_model) == ("anthropic/claude-sonnet-5.5", "anthropic/claude-opus-5.5")


def _error(cls, code, body=None):
    req = httpx.Request("POST", "https://openrouter.ai/api/v1/messages")
    return cls("boom", response=httpx.Response(code, request=req), body=body)


def _install(monkeypatch, answers):
    """answers: model → list of exceptions or JSON texts, consumed in order."""
    calls: list[str] = []

    class Messages:
        async def create(self, *, model, **kw):
            calls.append(model)
            item = answers[model].pop(0)
            if isinstance(item, Exception):
                raise item
            return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text=item)])

    monkeypatch.setattr(settings, "openrouter_api_key", "sk-or-test")
    monkeypatch.setattr(llm, "client", lambda: SimpleNamespace(messages=Messages()))
    return calls


async def _ask():
    return await llm.complete_json(model="primary", fallback_model="fallback", system="s", user="u",
                                   schema={"type": "object"})


BUDGET = {"error": {"code": 403, "message": "Key limit exceeded. $5.00 of $5.00 used.",
                    "metadata": {"limit_source": "openrouter_key_limit", "limit_usd": 5, "spend_usd": 5}}}


@pytest.mark.parametrize("error", [
    _error(anthropic.APIStatusError, 402),
    _error(anthropic.PermissionDeniedError, 403, BUDGET),
], ids=["no-credit", "spent-budget"])
async def test_no_credit_stops_the_batch_without_trying_the_fallback(monkeypatch, error):
    # Wrong: the generic "other 4xx → next model" path, which fails every item of a cycle one by one.
    calls = _install(monkeypatch, {"primary": [error], "fallback": ['{"ok": true}']})
    with pytest.raises(llm.LLMAuthError):
        await _ask()
    assert calls == ["primary"]


async def test_a_moderation_403_is_one_item_and_the_fallback_still_answers(monkeypatch):
    # Wrong: treating every 403 as fatal, so one flagged feed item aborts every daily cycle.
    flagged = {"error": {"code": 403, "message": "Input flagged", "metadata": {"reasons": ["x"], "flagged_input": "…"}}}
    calls = _install(monkeypatch, {"primary": [_error(anthropic.PermissionDeniedError, 403, flagged)],
                                   "fallback": ['{"ok": true}']})
    assert await _ask() == {"ok": True}
    assert calls == ["primary", "fallback"]


def _recording_client(monkeypatch, module, text):
    """A client whose messages.create records its keyword arguments and answers with `text`."""
    sent: list[dict] = []

    class Messages:
        async def create(self, **kw):
            sent.append(kw)
            return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text=text)])

    monkeypatch.setattr(settings, "openrouter_api_key", "sk-or-test")
    monkeypatch.setattr(module, "client", lambda: SimpleNamespace(messages=Messages()))
    return sent


PINNED = {"provider": {"order": ["anthropic"], "allow_fallbacks": False}}


async def test_structured_calls_are_pinned_to_anthropic(monkeypatch):
    # Wrong: leaving the provider to OpenRouter's router. Other providers serve the same slug but
    # ignore output_config, so an extraction comes back as fenced prose in a shape of its own.
    sent = _recording_client(monkeypatch, llm, '{"ok": true}')
    assert await _ask() == {"ok": True}
    assert sent[0]["extra_body"] == PINNED


async def test_the_source_scout_is_pinned_to_anthropic(monkeypatch):
    # Wrong: pinning complete_json but not the scout's own messages.create, the call that needs the
    # web-search tool and that came back with an invented schema 3 times in 4 unpinned (2026-11-25).
    from mhs.suggest import discover
    sent = _recording_client(monkeypatch, discover, '{"candidates": []}')
    assert await discover._call_live("s", "u") == {"candidates": []}
    assert sent[0]["extra_body"] == PINNED
