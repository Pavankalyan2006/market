import asyncio
import json
import logging

import numpy as np
import pytest
from fastapi.testclient import TestClient
from google.genai import types

from app.ai import service
from app.ai.gemini import GeminiAIProvider
from app.ai.provider import ToolSpec, ChatMessage
from app.ai.registry import Role, estimate_cost, price_for
from app.ai.usage import BudgetExceeded, usage
from app.analytics import indicators
from app.core import config
from app.core.security import RedactingFilter, redact
from app.main import app

TOKEN = "test-device-token-123"


@pytest.fixture(autouse=True)
def env(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(config.Settings, "model_config", {**config.Settings.model_config, "env_file": None})
    monkeypatch.setenv("MARKETMIND_DEVICE_TOKEN", TOKEN)
    monkeypatch.setenv("GEMINI_API_KEY", "")
    config.get_settings.cache_clear()
    s = config.get_settings()
    object.__setattr__(s, "data_dir", tmp_path)
    service.set_provider(GeminiAIProvider())
    yield
    config.get_settings.cache_clear()


def client():
    return TestClient(app)


H = {"Authorization": f"Bearer {TOKEN}"}


# ---------------- security ----------------
def test_health_reveals_no_secrets(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaSyFAKEFAKEFAKEFAKEFAKEFAKE12345")
    config.get_settings.cache_clear()
    r = client().get("/v1/health").json()
    assert r["gemini_configured"] is True
    assert "AIza" not in json.dumps(r)


def test_ai_routes_require_device_token():
    assert client().post("/v1/ai/chat", json={"messages": [{"role": "user", "text": "hi"}]}).status_code == 401
    assert client().post("/v1/ai/chat", headers={"Authorization": "Bearer wrong"}, json={"messages": [{"role": "user", "text": "hi"}]}).status_code == 401


def test_missing_gemini_key_gives_setup_error_not_fake_answer():
    r = client().post("/v1/ai/chat", headers=H, json={"messages": [{"role": "user", "text": "Analyse TCS"}]})
    assert r.status_code == 503
    assert r.json()["detail"]["code"] == "gemini_not_configured"


def test_redaction():
    assert "AIza" not in redact("key=AIzaSyABCDEFGHIJKLMNOPQRSTUVWX123")
    assert "secret123" not in redact("Authorization: Bearer secret123")
    rec = logging.LogRecord("x", logging.INFO, "", 0, "using GEMINI_API_KEY=AIzaSyABCDEFGHIJKLMNOPQRSTUV", None, None)
    RedactingFilter().filter(rec)
    assert "AIza" not in rec.msg


# ---------------- costs ----------------
def test_price_changes_on_dec_1():
    from datetime import date
    assert price_for("gemini-4-carbon", date(2026, 11, 30)).input_per_m == 2.0
    assert price_for("gemini-4-carbon", date(2026, 12, 1)).input_per_m == 4.0
    assert estimate_cost("gemini-3.5-flash-lite", 1_000_000, 0) == pytest.approx(0.30)
    assert estimate_cost("unknown-model", 10, 10) is None


def test_budget_enforced(monkeypatch, tmp_path):
    monkeypatch.setenv("MM_AI_DAILY_BUDGET_USD", "0.001")
    config.get_settings.cache_clear()
    object.__setattr__(config.get_settings(), "data_dir", tmp_path)
    usage.record(request_id="x", model="gemini-4-neon", role="x", input_tokens=1_000_000, output_tokens=0)
    with pytest.raises(BudgetExceeded):
        usage.check_allowed()


# ---------------- tool loop (mocked model) ----------------
def _fc_response(name, args):
    return types.GenerateContentResponse(candidates=[types.Candidate(content=types.Content(role="model", parts=[
        types.Part(function_call=types.FunctionCall(name=name, args=args))]))])


def _text_response(text):
    return types.GenerateContentResponse(candidates=[types.Candidate(content=types.Content(role="model", parts=[types.Part.from_text(text=text)]))])


def test_tool_loop_executes_only_permitted_tools(monkeypatch):
    p = GeminiAIProvider()
    calls = {"quotes": 0, "portfolio": 0}

    async def q(args):
        calls["quotes"] += 1
        return [{"symbol": "TCS.NS", "price": 3000, "price_time": "2026-11-27T10:00:00Z", "link": "https://example.test/x", "title": "t"}]

    async def pf(args):
        calls["portfolio"] += 1
        return {"holdings": [{"symbol": "TCS.NS"}]}

    tools = [ToolSpec("get_quotes", "q", {"type": "object", "properties": {}}, q),
             ToolSpec("get_portfolio", "p", {"type": "object", "properties": {}}, pf, permission="portfolio:read")]
    script = [_fc_response("get_portfolio", {}), _fc_response("get_quotes", {"symbols": ["TCS"]}), _text_response("TCS at ₹3000 (delayed).")]
    seen_contents = []

    async def fake_call(role, request_id, *, contents, config):
        seen_contents.append(list(contents))
        # automatic function calling must be disabled and portfolio tool must not be declared
        assert config.automatic_function_calling.disable is True
        names = [d.name for d in config.tools[0].function_declarations]
        assert "get_portfolio" not in names
        return script.pop(0)

    monkeypatch.setattr(p, "_call", fake_call)
    r = asyncio.run(p.generate_with_tools([ChatMessage("user", "price of TCS?")], tools, allowed_permissions={"market_data:read"}))
    assert r.text.startswith("TCS at")
    assert calls == {"quotes": 1, "portfolio": 0}          # requested-but-unpermitted tool never ran
    assert [c.ok for c in r.tool_calls] == [False, True]
    assert r.tool_calls[1].sources and r.tool_calls[1].sources[0]["link"] == "https://example.test/x"


def test_tool_errors_are_reported_not_hidden(monkeypatch):
    p = GeminiAIProvider()

    async def boom(args):
        raise ValueError("provider down; token=abc123")

    script = [_fc_response("get_quotes", {}), _text_response("Data unavailable.")]

    async def fake_call(role, request_id, *, contents, config):
        return script.pop(0)

    monkeypatch.setattr(p, "_call", fake_call)
    r = asyncio.run(p.generate_with_tools([ChatMessage("user", "x")], [ToolSpec("get_quotes", "q", {"type": "object"}, boom)], allowed_permissions={"market_data:read"}))
    assert r.tool_calls[0].ok is False and "abc123" not in (r.tool_calls[0].error or "")


def test_structured_output_rejects_invalid_json(monkeypatch):
    from app.api.ai import ResearchNote
    p = GeminiAIProvider()

    async def fake_call(role, request_id, *, contents, config):
        assert config.response_mime_type == "application/json"
        return _text_response('{"symbol": "TCS.NS", "outlook": "to the moon"}')

    monkeypatch.setattr(p, "_call", fake_call)
    with pytest.raises(ValueError, match="schema validation"):
        asyncio.run(p.generate_structured_output("x", ResearchNote))


# ---------------- deterministic indicators ----------------
def test_indicators_known_values():
    c = np.linspace(100, 200, 300)
    candles = [{"t": i, "o": x, "h": x + 1, "l": x - 1, "c": x, "v": 1000} for i, x in enumerate(c)]
    s = indicators.summary(candles)
    assert s["rsi14"] == 100.0               # monotonic rise
    assert s["trend"] == "uptrend"
    assert s["sma20"] == pytest.approx(float(c[-20:].mean()), abs=0.01)
    assert s["max_drawdown_1y_pct"] == 0.0


def test_falls_back_when_primary_overloaded(monkeypatch):
    from google.genai import errors
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaSyTESTTESTTESTTESTTESTTEST1234")
    monkeypatch.setenv("MM_MODEL_FALLBACKS", "gemini-3.5-flash-lite")
    config.get_settings.cache_clear()
    object.__setattr__(config.get_settings(), "data_dir", config.get_settings().data_dir)
    p = GeminiAIProvider()
    seen = []

    class FakeModels:
        async def generate_content(self, model, contents, config):
            seen.append(model)
            if model == "gemini-4-hydrogen":
                raise errors.ServerError(503, {"error": {"code": 503, "message": "high demand", "status": "UNAVAILABLE"}})
            return _text_response("ok from fallback")

    class Aio:
        models = FakeModels()

    class FakeClient:
        aio = Aio()

    p._client = FakeClient()  # type: ignore[assignment]
    r = asyncio.run(p.generate_with_tools([ChatMessage("user", "hi")], [], allowed_permissions=set()))
    assert seen == ["gemini-4-hydrogen", "gemini-4-hydrogen", "gemini-3.5-flash-lite"]
    assert r.model == "gemini-3.5-flash-lite" and r.text == "ok from fallback"


def test_redacts_new_format_google_key():
    from app.core.security import redact
    fake = "AQ." + "Xy7_-" * 6
    out = redact(f"calling gemini with {fake} now")
    assert fake not in out and "calling gemini" in out
