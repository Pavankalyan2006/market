# Phase 3 known limitations

1. **No runtime fundamentals.** Yahoo's fundamentals endpoint refuses honestly identified clients, and I won't spoof a browser to get around it. The Fundamental and Valuation agents therefore report "insufficient evidence", and the signal can't use fundamentals.
   - **Fix:** a licensed fundamentals API, for example stockinsights.ai (Indian filings) or EODHD Fundamentals ($59.99/mo; commercial use needs an enterprise plan).
2. **Poor runtime news for Indian stocks.** Yahoo's news search returns mostly US or unrelated stories. A strict company-name filter keeps wrong-company news out (it would otherwise have included "Reliance Worldwide"), so most Indian stocks get 0 headlines.
   - **Fix:** a licensed Indian news API, or NSE/BSE corporate announcement feeds.
3. **Forecasts show no edge yet.** On Reliance, nothing beat the random walk. The engine is honest about this, but there's no "predictive power" to show until better features and panel training are added.
4. **Survivorship bias isn't controlled.** The universe is today's list of listed stocks.
5. **No Postgres, Redis or pgvector:** Docker isn't installed. Reports are saved as JSON files and usage as JSONL.
6. **Financial RAG isn't built** (it needs a vector store and document sources).
7. **Server-side opportunity scanner and event calendar aren't built.** The on-device scanner from Phase 1 still works.
8. **Gemini overload.** `gemini-4-hydrogen` returned 503 "high demand" repeatedly. Fallbacks work but runs take 1–4 minutes.
9. **Personal-use data.** Yahoo data isn't licensed for redistribution.
10. **Backend reachability.** The backend runs on the PC and the phone reaches it only over USB (`adb reverse`).
11. **Debug-variant APK** with bundled JS (the Windows path-length workaround); not a signed release.
