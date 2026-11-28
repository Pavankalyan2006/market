# Model validation: point-in-time replay results

**Replay:** 10 large-cap stocks over 12 months, 4,550 resolved forecasts in total.
- The benchmark is `statistical`: a random walk with a volatility band.
- Error is mean absolute error (MAE).

| Horizon | Lowest error | Benchmark error | Notes |
|---|---|---|---|
| 1 session | statistical / consensus, 0.998% | 0.998% | Every perspective is within 1.5% of the benchmark. |
| 5 sessions | momentum, 2.849% | 2.854% | Trend is **degraded** (3.01%). |
| 20 sessions | mean_reversion, 6.33% | 6.511% | Trend is **degraded** (7.77%), and only 63% of outcomes fell inside its 80% band. |
| 60 sessions | statistical / consensus, 8.695% | 8.695% | Trend (13.5%) and momentum (9.25%) are **degraded**. |

**What the numbers show:**
- **Band coverage.** The benchmark's 80% band caught 70–86% of outcomes. The bands are somewhat too narrow at longer horizons.
- **Direction.** The perspectives that made directional calls got the direction right 42–56% of the time. That is no better than a coin flip.
- **Mean reversion at 20 sessions.** Its error was 2.8% lower than the benchmark, but that comes from 230 overlapping forecasts on 10 stocks. It is **not** a statistically established edge, and the app doesn't present it as one.
- **Consensus.** No perspective passed the Diebold-Mariano test, so the consensus correctly falls back to the benchmark.

**Conclusion:** on this data, none of the price-only models beats a random walk reliably. The app shows ranges, errors and these flags. It does not give buy/sell certainty.
