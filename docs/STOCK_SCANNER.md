# Stock scanner

`GET /v1/scanner/{kind}` scans the stored universe: 93 stocks have data. Results are cached for 15 minutes.

**Scans available:**
- breakouts and breakdowns (55-session, with volume ratio)
- ma_crossover, rsi_momentum, macd_confirmation, volume_expansion
- relative_strength (3-month and 6-month, vs NIFTY)
- trend_reversal (crossing the 200-DMA)
- support_test, low_volatility
- risk (high volatility, low liquidity, deep drawdown)

**Scans not available:** fundamental, valuation and event.
- These return `status: unavailable` with a reason, because there is no licensed fundamentals or events feed.
- They never return an empty or made-up list.

**Filters:** sector, cap (Large or Mid), price range, and minimum average traded value in ₹ crore. Results can be sorted and are paginated.

**Each result includes:**
- a plain-language reason
- the key numbers
- a liquidity tier
- an invalidation level

A scanner hit means a condition is true today. It is not a recommendation.

**Example (2026-11-27):** the relative_strength scan returned 10 matches. The top match was DIVISLAB, which outperformed NIFTY by 27.0 points over 3 months and 64.8 points over 6 months. The breakouts scan returned 0 matches that day.
