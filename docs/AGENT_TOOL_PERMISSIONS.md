# Agent tool permissions

| Tool | Permission | Reads | Never does |
|---|---|---|---|
| search_symbol | market_data:read | Symbol search | — |
| get_quotes | market_data:read | Delayed quotes (≤10 symbols) | — |
| technical_snapshot | market_data:read | 2 years of adjusted daily candles; numpy indicators | — |
| company_news | news:read | Headlines with publisher/date/link | — |
| get_portfolio | portfolio:read | The holdings snapshot sent with **this request**, only when the user switches on "Share my holdings" | Persist it, or read other users' data |

| Endpoint | Granted permissions |
|---|---|
| `POST /v1/ai/chat` | market_data:read, news:read, plus portfolio:read only if `share_portfolio=true` |
| `POST /v1/ai/research-note` | market_data:read, news:read |

No tool can place, modify or cancel orders, change settings, read files, run code, call arbitrary URLs or access credentials. Tool arguments are validated (types, lengths, ≤10 symbols) before execution.
