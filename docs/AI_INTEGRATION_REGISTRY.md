# AI and data integration registry (runtime)

*What the deployed MarketMind backend actually calls.*

| Integration | Where it runs | Auth | Data class | Licence | Status |
|---|---|---|---|---|---|
| Google Gemini API (`google-genai` 3.6.1) | Backend | `GEMINI_API_KEY` (server .env) | AI interpretation | Google APIs ToS | **Built; waiting for your key** |
| Yahoo Finance public endpoints | Backend + app | None | Delayed / EOD / news | **Not licensed for redistribution: personal use only** | Operational |
| Groww Trade API (read-only portfolio) | Backend (planned) | Groww API token (server-side only) | Holdings / positions | Groww API terms | **Not started: needs your Groww API subscription** (see GROWW_INTEGRATION.md) |
| Licensed NSE/BSE vendor | — | — | Real-time / delayed | Vendor + exchange licence | Not selected (budget decision) |

Allowlist rule: a runtime integration is added only after its licence, coverage, rate limits and credential flow are documented in DATA_SOURCE_REGISTRY.md. Development MCP connectors never become runtime dependencies.

| LangGraph 1.2.24 | Backend | none | orchestration | MIT | Operational |
| scikit-learn 1.9.1 | Backend | none | forecasting models | BSD | Operational |
