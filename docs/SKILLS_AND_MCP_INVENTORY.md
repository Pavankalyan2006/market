# Skills, MCP and plugin inventory

*Audited 28 Nov 2026.* Two separate registries. **Nothing in Registry A is available to MarketMind users.**

## A. Development tool registry (Claude Code, development-time only)

### Skills installed for this project
| Name | Source / commit | Maintainer | Purpose | Dependencies / permissions | Risk | Status |
|---|---|---|---|---|---|---|
| gemini-api-dev | github.com/google-gemini/gemini-skills @ `c4d0c62c1240` (Apache-2.0, 4.8k★) | Google (org) | Current Gemini SDK, model and API guidance | None. Docs only, no scripts. | Low. Reviewed; contains no install commands or key handling. | **Installed** at `MarketMind/.claude/skills/gemini-api-dev` by copying the files. The third-party `npx skills` installer was not run. |

### Skills already available in Claude Code (not installed by me) and relevant to the stages ahead
`engineering:*` (architecture, testing-strategy, code-review), `audit-suite:*` (security, perf, a11y audits), `aws-core:*` and `deploy-on-aws:*` (CDK, deployment), `data:*` (analysis, SQL), `mobile-app-design:*`, `stockinsights-india-plugin:stock-research`, `finsharpe:*` (needs sign-in), `eodhd-api:*` (needs sign-in), `bigdata-com:*` (connector broken), `security-review`, `simplify`, `code-review`.

### Candidates evaluated but not installed
| Candidate | Decision | Reason |
|---|---|---|
| gemini-live-api-dev, gemini-omni-flash-api (same repo) | Rejected | Voice and video generation aren't needed. omni-flash ships Python scripts that would need separate review. |
| LangGraph, RAG, time-series, React Native, Postgres skills from unknown registries | Deferred | Install per stage, only from first-party or well-maintained sources, after review. |

### MCP servers (development-time; probed read-only on 28 Nov)
| Server | India relevance | Status |
|---|---|---|
| NSE bhavcopy/AMFI mirror | NSE EOD OHLCV, indices, MF data | Operational (EOD ~1 day lag) |
| stockinsights.ai | Indian filings, financials, shareholding | Operational |
| Alpha Vantage | BSE quotes | Operational (free-tier limits) |
| Stocklake | `.NS` price, fundamentals, indicators | Operational (cross-checked RSI against the backend: 67.49 vs 67.46) |
| Webz news, NewsMCP, Newsverum | Indian business news | Operational |
| Stocktwits | Social sentiment (mostly US) | Operational |
| FMP | — | Needs a plan upgrade |
| EODHD, FinSharpe | — | Needs sign-in |
| AWS MCP | — | Not authenticated |
| Bigdata.com, airesearch, desktop-commander | — | Connection failed |

## B. MarketMind runtime integration registry (what the deployed app can call)
| Integration | Where it runs | Auth | Data class | Licence | Status |
|---|---|---|---|---|---|
| Google Gemini API (`google-genai` 3.6.1) | Backend | `GEMINI_API_KEY` (server .env) | AI interpretation | Google APIs ToS | **Built; waiting for your key** |
| Yahoo Finance public endpoints | Backend + app | None | Delayed / EOD / news | **Not licensed for redistribution: personal use only** | Operational |
| Groww Trade API (read-only portfolio) | Backend (planned) | Groww API token (server-side only) | Holdings / positions | Groww API terms | **Not started: needs your Groww API subscription** (see GROWW_INTEGRATION.md) |
| Licensed NSE/BSE vendor | — | — | Real-time / delayed | Vendor + exchange licence | Not selected (budget decision) |

Allowlist rule: a runtime integration is added only after its licence, coverage, rate limits and credential flow are documented in DATA_SOURCE_REGISTRY.md. Development MCP connectors never become runtime dependencies.
