# Sector intelligence

`sector_rotation()` covers 9 NSE sector indices. For each sector it reports:
- returns over 1d, 1w, 1m, 3m, 6m and 1y
- relative strength vs NIFTY 50 for each window, in percentage points
- an RRG-style quadrant (Leading, Weakening, Improving or Lagging), from 6-month RS level and 1-month RS momentum
- trend consistency over 12 weeks
- breadth: the share of universe members above their 50-DMA
- 55-session breakouts and breakdowns, and position vs the 200-DMA

It uses prices only. Institutional fund flows are **not** inferred from prices, as the spec requires. FII/DII flow data is listed as unavailable.

**As of 2026-11-27:**
- 3-month relative strength vs NIFTY: Bank +4.4, Pharma +3.8 and Financial Services +2.7 percentage points are the strongest. Metal −16.4, Energy −8.8 and Auto −8.7 are the weakest.
- Rotation quadrants: Leading is Bank, Financial Services and Realty. Improving is FMCG. Weakening is Pharma and IT. Lagging is Auto, Energy and Metal.
