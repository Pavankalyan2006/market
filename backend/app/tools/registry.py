"""Application-controlled tools the AI may request. Read-only; no tool can trade, change settings or read secrets.

Permissions (docs/AGENT_TOOL_PERMISSIONS.md):
  market_data:read  - quotes, history, technical snapshot, search
  news:read         - news headlines with publisher/link/date
  portfolio:read    - the portfolio snapshot the user sent with THIS request only
"""
from __future__ import annotations

from typing import Any

from ..ai.provider import ToolSpec
from ..analytics import indicators
from ..market_data import yahoo

MAX_SYMBOLS = 10


def _symbols(args: dict[str, Any]) -> list[str]:
    syms = args.get("symbols") or []
    if not isinstance(syms, list) or not syms or not all(isinstance(s, str) and 1 <= len(s) <= 25 for s in syms):
        raise ValueError("symbols must be a non-empty list of ticker strings")
    return syms[:MAX_SYMBOLS]


def _symbol(args: dict[str, Any]) -> str:
    s = args.get("symbol")
    if not isinstance(s, str) or not (1 <= len(s) <= 25):
        raise ValueError("symbol must be a ticker string such as RELIANCE.NS")
    return s


async def _get_quotes(args: dict[str, Any]) -> Any:
    return await yahoo.quotes(_symbols(args))


async def _technical_snapshot(args: dict[str, Any]) -> Any:
    ch = await yahoo.chart(_symbol(args), "2y", "1d")
    return {"symbol": ch["symbol"], "name": ch["name"], "price": ch["price"], "price_time": ch["price_time"],
            "data_class": ch["data_class"], "source": ch["source"], "technicals": indicators.summary(ch["candles"])}


async def _search(args: dict[str, Any]) -> Any:
    q = args.get("query")
    if not isinstance(q, str) or not (1 <= len(q) <= 80):
        raise ValueError("query must be a short string")
    return await yahoo.search(q)


async def _news(args: dict[str, Any]) -> Any:
    q = args.get("query")
    if not isinstance(q, str) or not (1 <= len(q) <= 80):
        raise ValueError("query must be a short string")
    return await yahoo.news(q, 10)


def build_tools(portfolio_snapshot: list[dict] | None = None) -> list[ToolSpec]:
    async def _portfolio(_: dict[str, Any]) -> Any:
        if not portfolio_snapshot:
            return {"holdings": [], "note": "No portfolio data was shared with this request."}
        return {"holdings": portfolio_snapshot, "source": "user-entered holdings sent from the app with this request"}

    return [
        ToolSpec("search_symbol", "Find NSE/BSE ticker symbols for a company name.",
                 {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}, _search),
        ToolSpec("get_quotes", "Latest delayed quotes (price, change %, day range, 52-week range, price_time) for up to 10 symbols. "
                 "Use .NS for NSE, .BO for BSE, ^NSEI for NIFTY 50, ^BSESN for SENSEX.",
                 {"type": "object", "properties": {"symbols": {"type": "array", "items": {"type": "string"}}}, "required": ["symbols"]}, _get_quotes),
        ToolSpec("technical_snapshot", "Deterministically computed technical indicators for one stock from 2 years of adjusted daily data: "
                 "SMA20/50/200, trend, RSI14, MACD, ATR, volume ratio, 1m/1y returns, volatility, max drawdown, 52-week range.",
                 {"type": "object", "properties": {"symbol": {"type": "string"}}, "required": ["symbol"]}, _technical_snapshot),
        ToolSpec("company_news", "Recent news headlines with publisher, date and link for a company or topic.",
                 {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}, _news, permission="news:read"),
        ToolSpec("get_portfolio", "The user's holdings that the app shared with this request (symbol, qty, average cost).",
                 {"type": "object", "properties": {}}, _portfolio, permission="portfolio:read"),
    ]
