# Phase 5 completion report

## What was built and works

- **Market data store**
  - SQLite with 5 years of end-of-day data: 120 instruments, 147,901 rows.
  - Incremental refresh, plus data quality and freshness reporting.
- **Market regime engine**
  - Deterministic and point-in-time.
  - Shows its evidence, conflicting indicators, invalidation levels, history, and what happened after each regime in the past.
- **Sector rotation**
  - Relative strength across 6 windows, RRG-style quadrants, breadth and trend consistency.
- **Scanner**
  - 11 technical scans with filters, plain-language reasons, liquidity tiers and invalidation levels.
- **Forecast tracking**
  - Every forecast is logged and later resolved against the actual price.
  - Point-in-time replay has produced 4,550 resolved forecasts.
  - Model health flags show "degraded" and "miscalibrated" models.
- **Backtester**
  - 6 strategies, all Indian delivery costs, fills at the next session's open.
  - Full metrics, robustness tests (walk-forward and cost sensitivity), and limitations attached to every result.
- **Macro overview**
  - 11 global series and sector-to-macro correlations, with unavailable data listed explicitly.
- **Mobile screens**
  - Market intelligence, Advanced scanner and Quant lab, installed and checked on the phone.
- **Tests and docs**
  - 37 automated tests passing.
  - 12 Phase 5 documents written from real results.

## Results, reported as they are

- No price-only model beats a random walk reliably at any horizon.
- The trend perspective is degraded at 5, 20 and 60 sessions.
- The regime label does not predict NIFTY's next 20 sessions.
- trend_following on RELIANCE returned −29.4% over 5 years. NIFTY 50 returned +50.2% over the same period.

## Not done, or limited, and why

| Item | Status |
|---|---|
| Fundamentals, valuation and event scans | Unavailable. There is no licensed feed, and Yahoo blocks fundamentals for honest clients. |
| RBI, CPI, GDP, IIP, India 10Y, FII/DII, Fed calendar | Unavailable without a licensed feed. Nothing is filled with made-up values. |
| Gemini Market Regime and Sector agents | Not added. The regime and sector engines are deterministic. Gemini agents could narrate their evidence later. |
| Groww portfolio sync | Dropped at the user's request. The manual portfolio remains. |
| PostgreSQL / Redis | Not installed on this machine. SQLite sits behind a store module and can be swapped out. |
| AWS deployment | Not done. Paid resources need explicit approval. |
| TATAMOTORS, LTIM | The data provider returns nothing for these symbols after symbol changes. |
| Backtest survivorship bias | Disclosed. The universe is today's constituents. |

## Safety

- No orders are placed and nothing connects to a broker. No backtested strategy is ever deployed.
- No API key is in the app or in Git. The device token stays on the phone's keystore and on the server.
- All data is labelled end of day or delayed. Nothing is presented as live.
