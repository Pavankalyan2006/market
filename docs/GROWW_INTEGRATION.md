# Groww integration: status and plan (Stage E, not started)

**Blocked on:** a Groww Trade API subscription and an API token for your own account. Nothing has been built against Groww yet, and no Groww data is shown anywhere in the app.

## What the official docs say (read 28 Nov 2026)
- Portfolio endpoints: **holdings** (from the DEMAT account) and **positions** (filterable by segment). The Python SDK exposes `get_holdings_for_user` / `get_positions_for_user`.
- Auth: an access token generated in Groww account settings. The docs also describe an API key + secret/TOTP flow. Tokens expire daily.
- Limits on non-trading endpoints: 10 req/s, 250/min, 3,000/day.
- Price: one third-party review says ₹499/month + taxes. **Not confirmed on an official Groww page.** Check groww.in/trade-api before subscribing.
- Sources: [Groww API docs](https://groww.in/trade-api/docs/curl), [portfolio (Python SDK)](https://groww.in/trade-api/docs/python-sdk/portfolio), [review](https://www.chittorgarh.com/broker/groww/api-for-algo-trading-review/173/)

## Planned design (read-only)
- `backend/app/integrations/groww/`: plugin adapter, holdings + positions only. **No order endpoints are imported or wrapped.**
- The token is entered once through a backend-only setup command and stored encrypted (OS keyring locally; AWS Secrets Manager in production). It never reaches the app, Gemini, logs or Git.
- Sync service: manual refresh plus a configurable schedule; deduplication by (symbol, exchange, segment); holdings and positions kept separate; every record carries `source` and `synced_at`.
- If the token expires: the sync status goes to `reauth_required` and the app shows a reconnect card.
- Fallback that works today: manual transaction entry (Portfolio → + Trade).

## Never
Ask for your Groww password, OTP or UPI PIN; scrape Groww's website; store cookies; send credentials to Gemini; or enable any order or trading permission.

## What I need from you to start Stage E
1. Confirm you've subscribed to the Groww Trade API (or tell me whether it's free for your account).
2. Generate the API token in Groww and add it to `backend/.env` yourself as `GROWW_API_TOKEN=` (don't paste it in chat).
