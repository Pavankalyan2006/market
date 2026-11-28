# Event intelligence: not available

Earnings dates, dividends, splits, board meetings and results calendars need a feed from the exchange or a licensed corporate-actions provider. The app has neither, so it does **not** invent event dates.

- The `event` scanner returns `status: unavailable`, with this reason.
- The research pipeline's event agent sees only headlines that were actually retrieved. When it doesn't have enough evidence, it says so.

**How to add it later:** connect a licensed NSE/BSE corporate-announcements feed, or a broker or data API the user is licensed to use. It would plug into `app/market/store.py` as a new table.
