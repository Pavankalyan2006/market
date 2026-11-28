# Model validation report: forecast-engine-1.0.0

**Live run:** RELIANCE.NS, data through 27 Nov 2026 (5 years of daily data, walk-forward, purge = h). Run `rr_20261128093157_0baf51`.

| h (sessions) | Status | Model shown | OOS tests | 80% coverage (rw / ewma / gbr) | Pinball (rw / ewma / gbr) | Direction acc vs baseline | Brier vs base rate |
|---|---|---|---|---|---|---|---|
| 1 | baseline only | baseline_rw | 400 | 0.85 / 0.83 / 0.82 | 0.00311 / 0.00311 / 0.00311 | 0.505 vs 0.497 | 0.253 vs 0.250 |
| 5 | baseline only | baseline_rw | 400 | 0.81 / 0.78 / 0.76 | 0.00750 / 0.00753 / 0.00765 | 0.465 vs 0.505 | 0.269 vs 0.250 |
| 10 | baseline only | baseline_rw | 400 | 0.81 / 0.79 / 0.74 | 0.01066 / 0.01092 / 0.01143 | 0.480 vs 0.497 | 0.286 vs 0.250 |
| 20 | **baseline only** (after fix) | baseline_rw | 400 | 0.82 / 0.76 / 0.68 | 0.01414 / 0.01485 / 0.01617 | 0.565 vs 0.477 | **0.286 vs 0.250 → uncalibrated** |
| 60 | baseline only | baseline_rw | 112* | 0.84 / 0.80 / — | 0.02309 / 0.02501 / — | — | — |
| 120 | baseline only | baseline_rw | 106* | 0.91 / 0.82 / — | 0.03064 / 0.03405 / — | — | — |
| 250 | baseline only | baseline_rw | 93* | 1.00 / 0.94 / — | 0.03495 / 0.03934 / — | — | — |

\*Overlapping windows; the effective sample size is much smaller.

## Findings
1. **No model beat the random-walk baseline** on Reliance at any horizon (pinball loss). The app therefore shows the baseline volatility band, labelled "baseline only".
2. **The 20-session direction model had an accuracy edge but was miscalibrated** (Brier worse than the base rate). The first live run showed "P(up) 63%". That output was wrong to show: the rule was tightened, a test was added, and it's now suppressed.
3. **The baseline band is slightly conservative** at short horizons (coverage 0.81–0.85 vs the 0.80 target) and wide at 250 sessions (1.00), as expected with few independent periods.
4. **Leakage test:** on a simulated random walk, no model is validated and direction accuracy stays within 50 ± 12% (`tests/test_research.py`).

Per-stock and per-sector performance tracking across runs is stored in each saved run (`backend/data/research/`). A cross-run model registry and drift dashboard are not built yet.
