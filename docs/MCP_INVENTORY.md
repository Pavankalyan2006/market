# MCP inventory (development-time)

*Split from SKILLS_AND_MCP_INVENTORY.md, 28 Nov 2026. Development-time only: none of this is available to app users.*

### MCP servers (development-time; probed read-only on 28 Nov)
| Server | India relevance | Status |
|---|---|---|
| NSE bhavcopy/AMFI mirror | NSE EOD OHLCV, indices, MF data | Operational (EOD ~1 day lag) |
| stockinsights.ai | Indian filings, financials, shareholding | Operational |
| Alpha Vantage | BSE quotes | Operational (free-tier limits) |
| Stocklake | `.NS` price, fundamentals, indicators | Operational (cross-checked RSI against the backend: 67.49 vs 67.46) |
| Webz news, NewsMCP, Newsverum | Indian business news | Operational |
| Stocktwits | Social sentiment (mostly US) | Operational |
| FMP | — | Needs a plan upgrade |
| EODHD, FinSharpe | — | Needs sign-in |
| AWS MCP | — | Not authenticated |
| Bigdata.com, airesearch, desktop-commander | — | Connection failed |

