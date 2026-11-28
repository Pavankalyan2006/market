# Market regime engine

`app/market/analytics.py::regime_at` is deterministic and point-in-time. Classifying date *t* uses only data up to *t*, and a test checks this.

**Inputs:**
- **NIFTY 50 trend score**, from −4 to +4. It combines price vs the 50- and 200-DMA, the 50- vs the 200-DMA, and the 63-session return.
- **Breadth**: the share of universe stocks above their 50- and 200-DMA.
- **Volatility**: India VIX, and NIFTY 20-day volatility compared with its 1-year median.

**Labels:**
- Strong bullish, Weak bullish, Sideways, Weak bearish, Strong bearish
- Uncertain / transition, when trend and breadth disagree
- High volatility, when VIX is above 25 or volatility is more than 1.8× its median. This label overrides the others.

**Also reported:**
- advance/decline for the last session
- average 60-day pairwise correlation
- conflicting indicators
- what would invalidate the current view
- weekly regime history
- the NIFTY return over the next 20 sessions observed after each label

**Finding (2026-11-27, label "Weak bullish"):** the labels do **not** sort future returns.
- "High volatility" (n=19) and "Weak bearish" (n=15) were followed by the *highest* median 20-session returns: +2.5% and +1.5%.
- Samples are small and overlap.
- The regime describes current conditions. It is not a forecast, and the app says so.
