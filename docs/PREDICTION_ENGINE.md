# Prediction engine: Phase 5 additions

`PREDICTION_METHODOLOGY.md` describes the multi-perspective engine, `perspectives-1.0.0`. It has statistical, trend, mean-reversion and momentum perspectives, plus a consensus.

**What Phase 5 adds:**

- **Logging.** `GET /v1/predictions/{symbol}` forecasts from the stored history and saves every forecast to the `forecasts` table.
  - The table is unique on source, symbol, model, version, horizon and as-of date.

- **Resolution.** When a forecast falls due, it is checked against the actual close. The target session is found with the NIFTY trading calendar. Each check records:
  - the absolute error
  - whether the outcome fell inside the 80% band
  - whether the direction was right
  - A forecast within ±0.2% of the current price doesn't count as a directional call. Direction accuracy is only reported once there are at least 30 calls.

- **Replay.** `POST /v1/models/replay` re-runs forecasts as of past dates, using only the data available on each date (point-in-time). This builds a track record without waiting months.

- **Registry.** `REGISTRY` lists the models that are live. `EVALUATED_NOT_DEPLOYED` lists models that were tested and rejected, with the reason.
