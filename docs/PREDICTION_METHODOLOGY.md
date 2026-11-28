# Prediction and signal methodology

Code: `backend/app/research/forecast.py` (engine `forecast-engine-1.0.0`) and `rules.py` (signal v1). **Gemini never produces a forecast number.** It only explains engine output.

## Forecasts
- **Horizons:** 1, 5, 10, 20, 60, 120 and 250 trading sessions. Intraday is not offered, because no licensed intraday feed is connected.
- **Data:** 5 years of split- and dividend-adjusted daily OHLCV.
- **Features:** 1/5/20/60-day log returns, 20/60-day realised volatility, distance from the 20-day average, and log volume ratio.
- **Distribution models** (each gives the 10th, 50th and 90th percentile of the h-session log return):
  - `baseline_rw`: zero drift, with the last year's volatility scaled by √h.
  - `ewma_vol`: RiskMetrics EWMA volatility (λ = 0.94) plus half of the historical drift. This captures volatility clustering, GARCH-style.
  - `gbr_quantile`: scikit-learn gradient-boosted quantile regression (60 trees, depth 2). Used for h ≤ 20 only.
- **Direction model:** L2-regularised logistic regression (h ≤ 20). It's compared against an always-majority baseline and a 20-day-momentum baseline.
- **Validation:**
  - Expanding-window walk-forward.
  - **Purge:** a training row i is used only if i + h < test index, so no label overlaps the test window.
  - Daily test points for h ≤ 20; every 5th session for longer horizons (overlapping windows, flagged as such).
  - Models are refit periodically, using only data before the test point.
- **Metrics:** 80% interval coverage, pinball loss, MAE of median return, directional accuracy, precision, recall, F1, Brier score (against the base rate) and calibration buckets.
- **Promotion rules:**
  - A distribution model is shown only if it beats `baseline_rw` on pinball loss by more than 1% and its coverage is within ±12 points of 80%.
  - A direction probability is shown only if accuracy beats both baselines by more than 2 points, with at least 100 out-of-sample tests, **and** its Brier score is below the base rate's.
  - Otherwise the band is labelled `baseline_only`, and no probability is shown.
- **Excluded for now:** ARIMA, LightGBM/XGBoost/CatBoost, LSTM/GRU and TFT. With about 1,240 daily rows per stock, deep models aren't justified yet. They'll be evaluated against these same baselines once panel (multi-stock) training data exists.
- **Bias controls:** look-ahead (purge and expanding window), leakage (the random-walk test proves no spurious skill), corporate actions (adjusted closes). Survivorship bias is **not yet controlled**: the stock universe is today's list.

## Research signal (deterministic rule set v1)
- **Score inputs:**
  - Technical score (40%): long and medium trend, MACD, RSI extremes, 55-day breakout or breakdown, 6-month relative strength.
  - Fundamental score (30%): only when at least 3 ratios are available.
  - Validated 20-session direction probability (20%).
  - Volatility penalty (10%).
- **Labels:**
  - `Positive research setup` ≥ 0.35; `Caution` ≤ −0.15; `Negative research setup` ≤ −0.35; otherwise `Neutral / monitor`.
  - Fewer than 2 evidence components → `Insufficient evidence`.
  - Any critical adversarial objection → `Caution`.
- **Levels:** invalidation = min(price − 2×ATR, first support − 0.5×ATR); conservative target = first resistance (or +2×ATR); extended target = validated 20-session q90.
- Buy/Hold/Sell wording is **not used** until a SEBI RA/IA legal review approves it.
