# MarketMind AI — Project Status

*Last updated: 28 Nov 2026 (after Stages A–C)*

## Institutional upgrade: stage tracker
| Stage | Status | Verified evidence | Blocker |
|---|---|---|---|
| A: repo and architecture audit | ✅ Done | `docs/STAGE_A_AUDIT.md` | — |
| B: Gemini migration and secure config | ✅ Code done; ⏸ live AI untested | Backend `/v1/health`, auth, usage and models endpoints run; phone linked over `adb reverse` and shows server status; 10/10 backend tests; `tsc` clean; zero Anthropic refs in the mobile runtime | **Your `GEMINI_API_KEY`** in `backend/.env` |
| C: skills/MCP/plugin inventory | ✅ Done | `docs/SKILLS_AND_MCP_INVENTORY.md`; gemini-api-dev skill reviewed and installed (pinned commit) | — |
| D: external integration registry | ⏳ Next | — | Data-vendor choice and budget |
| E: Groww read-only portfolio | ✖ Dropped at your request (28 Nov) | Plan kept in `docs/GROWW_INTEGRATION.md` for reference; no code | — |
| Phase 3: Gemini multi-agent intelligence | 🟡 Partly done (see docs/PHASE3_IMPLEMENTATION_PLAN.md) | Gemini live; LangGraph pipeline with 11 agents verified on Reliance (audit passed, 60 citations); forecast engine with walk-forward validation; Agent Center on the phone; 22 tests | Licensed fundamentals and news source; Docker/Postgres for RAG |
| Multi-perspective prediction | ✅ Built | 8 perspectives, walk-forward + Diebold-Mariano gate, consensus; Prediction Center screen; 26 backend tests | Licensed fundamentals/news to add those perspectives |
| F–Q (remaining) | ⏳ Not started | — | Docker for Postgres/Redis; AWS approval |

Nothing in F–Q is claimed as built. The on-device features below predate this upgrade and still work.

## Earlier delivery: personal-mode Android app (on-device analytics)

| Area | Status | Notes |
|---|---|---|
| Phase A: environment discovery | ✅ | `docs/ENVIRONMENT_DISCOVERY.md` |
| Architecture + AWS cost estimate | ✅ | `docs/architecture/ARCHITECTURE.md` |
| Data layer with swappable provider adapters | ✅ | Yahoo adapter (unofficial, delayed, personal use) with retry/backoff and cache |
| Home dashboard | ✅ | Indices (NIFTY 50/BANK/NEXT 50/MIDCAP 100, SENSEX, VIX), breadth, sentiment, AI summary, sectors, gainers/losers/most active, results calendar, news |
| Stock explorer + search + watchlists | ✅ | Search any NSE/BSE symbol; ~95-stock reference universe with sector/cap filters; multiple watchlists |
| Stock intelligence page | ✅ | Market info, candlestick/line charts 1D–5Y with SMA/EMA/Bollinger/VWAP, RSI/MACD panels, S/R levels, NIFTY comparison, technicals, fundamentals, news, AI tab |
| Technical analysis | ✅ | RSI, MACD, SMA/EMA, VWAP, Bollinger, ATR, ADX/DI, OBV, S/R clusters, volume profile, trend, breakout/breakdown |
| Fundamental analysis | ⚠️ partial | Growth, margins, ROE/ROA, D/E, cash flow, quarterly/annual results, PEG valuation. The free source rate-limits often. No ROCE, no FII/DII split. |
| News intelligence | ✅ | Headlines with source, date and link; tone, catalyst tags, unverified-wording flag |
| ML prediction (7 horizons) | ✅ | Walk-forward validated logistic model vs baselines, honest fallback, empirical price ranges, on-device prediction log resolved against outcomes |
| Multi-agent system | ✅ | Chief, Research, Technical, Fundamental, News, Sentiment, ML, Signal, Portfolio, Risk, Opportunity, Advisor. Failure-isolated with an activity log. |
| Buy/Sell signal intelligence | ✅ | Multi-group agreement, no-trade outcome, entry/target/stop, R:R, expiry, evidence for/against |
| Alerts & notifications | ✅ | Local notifications, background checks (≥15 min), dedupe on state change, cooldown, quiet hours, price rules, inbox |
| Portfolio | ✅ | Transactions, average cost, realised/unrealised P&L, dividends, allocation, concentration warnings, vs NIFTY, drawdown |
| Risk | ✅ | Volatility, VaR, max drawdown, beta, position-sizing scenarios (≤5% risk cap, ≤20% per position) |
| Backtesting | ✅ | 5 strategies, next-open execution, costs, slippage, SL/target, CAGR/Sharpe/PF/MDD/equity curve vs buy and hold |
| AI Advisor | 🔁 Migrated to Gemini (Stage B) | Now runs on the backend; needs GEMINI_API_KEY |
| Compare, scanner, prediction history, agent activity, settings | ✅ | |
| Dark/light theme, skeletons, empty and error states, freshness labels | ✅ | |

## Not done yet (and why)

| Item | Blocker |
|---|---|
| Licensed real-time NSE/BSE data | Needs a vendor contract and budget (see discovery doc §5) |
| Backend (FastAPI/Postgres/Redis), server-side agents, LangGraph | Only needed for public mode; waiting on your product decision |
| AWS deployment | Needs AWS credentials + cost approval (ARCHITECTURE.md §3) |
| Server ML pipeline (XGBoost/LightGBM/LSTM/TFT comparison, model registry, drift monitoring) | Belongs with the backend |
| Push via FCM/APNs, email, Telegram | Needs a backend + Expo/Firebase accounts. Local notifications work now. |
| iOS build | Needs an Apple Developer account ($99/yr). The code is cross-platform. |
| Automated tests (unit/UI) | Engine smoke tests exist (`mobile/scripts/`). Jest suite still to add. |
| Git repository / GitHub | Waiting for your OK to create a private repo |
| SEBI RA/IA registration, NSE data licence | Required before any public release |

## Known limitations
- Prices are ~15 min delayed or end-of-day from an unofficial source. Never use them for execution.
- Exchange holidays are not hard-coded; screens show the provider's own timestamp instead.
- Background alerts run when Android allows (≥15 min, needs network and battery). Not real-time.
- ML models show little or no out-of-sample edge on most large caps. The app says so instead of hiding it.

## How to rebuild and install
Windows needs three things for the React Native C++ build (all done on this PC on 28 Nov 2026):
1. **Long paths enabled** (Administrator): `LongPathsEnabled = 1`.
2. **SDK CMake 3.31.6** (ninja 1.12) in `%LOCALAPPDATA%\Android\Sdk\cmake.31.6`, pinned in `android/app/build.gradle` with a short `buildStagingDirectory "C:/b"`.
3. **A short project path:** the build copy lives at `C:\m`. Debug variant with JS bundled in (`debuggableVariants = []`), so no dev server is needed.

```
robocopy MarketMind\mobile C:\m /MIR /XD build .cxx .gradle    (then re-copy node_modules without /XD)
cd C:\mndroid
gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a      (with Python's pip cmake removed from PATH)
adb install -r appuild\outputspk\debugpp-debug.apk
```
A prebuilt APK is at `MarketMind-AI.apk`. Note: `npx expo prebuild --clean` regenerates `android/` and drops the build.gradle edits; re-apply them or move them into a config plugin.

## Phase 5 (2026-11-28)
Market data store, regime, sector rotation, scanner, forecast monitoring, backtesting and macro are built, tested (37 passing) and checked on the phone. See docs/PHASE_5_COMPLETION_REPORT.md. Main finding: no price-only model beats a random walk reliably.
