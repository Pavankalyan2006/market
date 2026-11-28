# Phase 5 test report (2026-11-28)

## Automated tests

`pytest` result: **37 passed** (11 AI, 15 research, 11 Phase 5). The Phase 5 tests use synthetic fixtures only.

**Backtester**
- Indian delivery cost arithmetic: ₹20 brokerage cap, stamp duty charged on buys only.
- No lookahead: orders fill at the next session's open, not at the close that triggered the signal.
- Drawdown and other metrics stay consistent with each other, and the limitations are always attached to results.
- Costs reduce returns.

**Market data store**
- Upserts are idempotent.
- Quality flags detect missing trading days.

**Market regime**
- Strong bullish on a broad uptrend.
- The High volatility label overrides the trend label.
- Classification is point-in-time: later data never changes an earlier label.

**Scanner**
- Each match explains why it matched.
- Scans without a data source return `unavailable`.

**Forecast tracking**
- Forecasts resolve against actual closes on the trading calendar.
- Duplicate forecasts are ignored.

**API security**
- Every Phase 5 route requires the device token.
- The backtest strategy must be one of the allowed names; anything else returns 422.

## Live API checks (backend 0.5.0)

All of these returned 200 with real data:

| Endpoint | Response time |
|---|---|
| `/v1/market/regime` | 5.8 s |
| `/v1/market/sectors` | 1.6 s |
| `/v1/macro/overview` | 0.4 s |
| `/v1/market-data/freshness` | 19.6 s |
| `/v1/scanner/*` | 3.8 s first call, then cached |
| `/v1/models/health` | 0.2 s |
| `POST /v1/backtests` | under 1 s |

The freshness check is slow because it scans every instrument.

## Mobile app

- `tsc --noEmit` passes clean.
- A debug APK was built for arm64-v8a and installed on the phone over USB (device DIPZTSX8JVQ8QGL7, model IV2201).

**Seen on the phone (screenshots):**
- Market intelligence:
  - Regime: "Weak bullish", conflicting indicators, invalidation levels, history.
  - Sectors: relative-strength bars, rotation map, sector cards.
- Quant lab, Model health: replay rows, with "too few to score" shown for sparse directional calls.
- Advanced scanner, Relative strength: 10 of 93 stocks with reasons and invalidation levels.

**Not exercised on the phone:**
- the Macro and Data health tabs
- the scanner's filters
- the Backtest lab buttons on the phone (the same endpoint was tested directly on the backend)

## Issue found during device testing

After reinstalling the app, the device token had to be entered again. My first attempts typed it through `adb` with literal quote marks around it, so the server rejected it with 401.

- Fix: re-typed the token without quotes.
- I found it with a temporary length-only log line on the server. That line has been removed.
- **Fixed:** Settings now checks the token against the server with an authenticated request before it shows "linked". It reports one of five states: accepted, rejected, missing, server unreachable, or server not configured.
- **Fixed:** surrounding quotes and whitespace are stripped from pasted tokens.
- **Checked on the phone:**
  - a wrong token shows a red "rejected by the server" message
  - the right token wrapped in quotes is cleaned up and accepted
  - after reinstalling, the stored token is checked and accepted
