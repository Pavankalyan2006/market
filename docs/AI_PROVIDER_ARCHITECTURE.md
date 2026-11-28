# AI provider architecture

```
Android app ──HTTPS/adb-reverse──► FastAPI /v1/ai/* (device-token auth)
                                      │
                                      ▼
                         AIProvider (abstract, app/ai/provider.py)
                         ├─ GeminiAIProvider (google-genai 3.6.1)   ← only implementation in use
                         └─ (future: other providers behind the same interface)
                                      │  function declarations only
                                      ▼
                         Tool registry (app/tools/registry.py) ── read-only, permissioned
                         ├─ search_symbol, get_quotes, technical_snapshot   market_data:read
                         ├─ company_news                                    news:read
                         └─ get_portfolio (this request's opt-in snapshot)  portfolio:read
```

**Interface** (`AIProvider`): `generate_text`, `generate_structured_output`, `generate_with_tools`, `generate_embedding`, `summarize`, `classify`, `stream_response`, `check_health`, `get_usage`, `get_model_capabilities`.

## Guarantees enforced in code (tested in `backend/tests/test_ai.py`)
1. **No automatic function calling.** `AutomaticFunctionCallingConfig(disable=True)`. The model only requests tools; the backend checks permission, validates arguments, executes the tool and returns the result.
2. **Permission filtering.** Tools outside `allowed_permissions` are never declared. If the model asks for one anyway, it's refused and logged as `ok=false`, and the tool never runs.
3. **Numbers come from tools.** The system prompt forbids stating numbers that aren't in tool results. Indicators are computed with numpy (`app/analytics/indicators.py`), not by the LLM.
4. **Structured outputs are validated.** `response_mime_type=application/json` + `response_json_schema` from the Pydantic model, then `model_validate_json`. One repair attempt, then a hard failure; invalid output never reaches downstream code.
5. **No fake answers.** A missing key returns `503 gemini_not_configured`; budget or rate limits return `429`; provider errors return `502`.
6. **Secrets.** The key is read from the server `.env` as a `SecretStr`. Logs pass through a redaction filter (Google keys, bearer tokens, `Authorization` headers, `key=`/`token=` pairs).
7. **Retries.** 429/5xx get exponential backoff (4 attempts). Other errors surface.
8. **Tool failures are visible.** They're reported to the model and to the app, never silently swallowed.

## Anthropic removal (Stage B)
`@anthropic-ai/sdk`, `src/ai/llm.ts`, the on-device key storage, `claude-*` model IDs and all Anthropic UI text were removed from the mobile runtime. `grep -ri anthropic mobile/src mobile/package.json` finds nothing. Anthropic appears only in development tooling (Claude Code itself), which is not part of the app.

## Known follow-ups
- Google now recommends the **Interactions API** (`client.interactions.create`), GA on `v1`, over `generate_content`. Both work in SDK 3.6.1. Migrating is planned; the provider interface isolates the change.
- `stream_response` and `generate_embedding` are implemented but not yet used by the app; they'll be used in Stage K (RAG).
- The LangGraph multi-agent orchestrator is Stage F. Today the on-device agents (TypeScript) plus this tool-calling assistant cover research.
