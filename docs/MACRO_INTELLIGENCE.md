# Macro intelligence

`GET /v1/macro/overview` covers 11 end-of-day series:
- currency: USD/INR, DXY
- commodities: Brent, WTI, gold, silver, natural gas
- rates: US 10-year yield
- indices: S&P 500, Nasdaq, Nikkei

For each series it returns:
- the latest value
- the change over 1 week, 1 month and 1 year
- a sparkline

It also returns the 1-year correlations of daily returns between each sector index and four series: USD/INR, Brent, the US 10-year yield and the S&P 500.

Correlation is **not** causation. The screen says so, and the app makes no causal claim.

These need a licensed feed and are not available yet. The app lists them explicitly and never fills them with made-up values:
- RBI policy rate and calendar
- CPI and WPI inflation
- GDP and IIP
- India 10-year G-sec yield
- FII and DII flows
- the Fed calendar
