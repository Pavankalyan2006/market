# Market data architecture (Phase 5)

**Store:** SQLite at `backend/data/market.db` (git-ignored).
- Tables: `instruments`, `prices` (PK symbol+date, upsert), `ingest_log`, `forecasts`.
- PostgreSQL, Redis and Docker are not installed on this machine, and SQLite is enough for a single user.
- All access goes through `app/market/store.py`, so the database can be swapped later.

**Coverage (ingest on 2026-11-28):** 120 instruments and 147,901 daily rows.
- Included: the 95-stock universe, 9 sector indices, NIFTY 50/100/200/500, Next 50, SENSEX, India VIX and 11 macro series.
- Failed: `TATAMOTORS.NS` and `LTIM.NS`. The provider returns no data for them because the symbols changed after corporate actions. They are reported in data health, not hidden.
- No history from the provider: NIFTY Midcap 100 and Smallcap 100.

**Source:** the unofficial Yahoo Finance chart endpoint.
- It returns adjusted end-of-day candles. The client sends the honest User-Agent `MarketMind/0.2 (personal research)`.
- This is personal-use, delayed or end-of-day data, and it is never shown as live.
- Nothing is scraped and no access control is bypassed.
- The fundamentals endpoint is blocked for honest clients, so fundamentals are marked unavailable.

**Ingest:**
- The first run fetches 5 years. Later runs fetch 1 month and upsert it, so ingest is idempotent (tested).
- Trigger it with `POST /v1/market-data/refresh`. A refresh also resolves forecasts that are due.

**Quality checks** (`GET /v1/market-data/freshness`):
- missing sessions against the NIFTY 50 trading calendar
- zero-volume days
- jumps over 20% (possible bad ticks or unadjusted corporate actions)
- staleness against NIFTY
- failures in the last ingest
