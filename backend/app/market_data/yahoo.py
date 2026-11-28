"""Development market-data adapter (Yahoo Finance public endpoints).

PERSONAL-USE / DEVELOPMENT ONLY: not licensed for redistribution. Data is delayed (~15 min) or end-of-day and is
labelled that way in every payload. Replace with a licensed vendor adapter before any public release
(docs/DATA_LICENSE_AND_LIMITATIONS.md).
"""
from __future__ import annotations

import asyncio
import time
from datetime import datetime, timezone
from typing import Any

import httpx
from urllib.parse import quote

SOURCE = "Yahoo Finance (unofficial, delayed; personal use)"
Q1 = "https://query1.finance.yahoo.com"
_cache: dict[str, tuple[float, Any]] = {}
_client: httpx.AsyncClient | None = None


def _http() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(timeout=15, headers={"Accept": "application/json", "User-Agent": "MarketMind/0.2 (personal research)"}, follow_redirects=True)
    return _client


async def _get(url: str, ttl: float) -> Any:
    hit = _cache.get(url)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    delay = 0.8
    for attempt in range(3):
        r = await _http().get(url if attempt % 2 == 0 else url.replace("://query1.", "://query2."))
        if r.status_code in (429, 500, 502, 503) and attempt < 2:
            await asyncio.sleep(delay)
            delay *= 2
            continue
        r.raise_for_status()
        data = r.json()
        _cache[url] = (time.time(), data)
        return data
    raise RuntimeError("market data provider unavailable")


def normalize_symbol(s: str) -> str:
    u = s.strip().upper()
    return u if (u.startswith("^") or "." in u or "=" in u) else f"{u}.NS"


def _iso(ts: float | None) -> str | None:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat() if ts else None


async def chart(symbol: str, range_: str = "1y", interval: str = "1d") -> dict:
    sym = normalize_symbol(symbol)
    j = await _get(f"{Q1}/v8/finance/chart/{sym}?range={range_}&interval={interval}&includePrePost=false&events=div%2Csplits", ttl=600)
    res = (j.get("chart") or {}).get("result") or []
    if not res:
        raise ValueError(f"No price data for {sym}")
    r = res[0]
    q = r["indicators"]["quote"][0]
    adj = (r["indicators"].get("adjclose") or [{}])[0].get("adjclose")
    candles = []
    for i, t in enumerate(r.get("timestamp") or []):
        c = q["close"][i]
        if c is None or q["open"][i] is None:
            continue
        k = (adj[i] / c) if adj and adj[i] is not None and c else 1.0  # adjust for splits/bonus/dividends
        candles.append({"t": t, "o": q["open"][i] * k, "h": q["high"][i] * k, "l": q["low"][i] * k, "c": c * k, "v": q["volume"][i] or 0})
    m = r["meta"]
    return {"symbol": sym, "name": m.get("longName") or m.get("shortName") or sym, "currency": m.get("currency"),
            "exchange": m.get("fullExchangeName"), "price": m.get("regularMarketPrice"),
            "prev_close": candles[-2]["c"] if len(candles) >= 2 else m.get("previousClose"),
            "price_time": _iso(m.get("regularMarketTime")), "candles": candles,
            "data_class": "delayed" if interval in ("1m", "5m", "15m") else "end_of_day", "source": SOURCE}


async def quotes(symbols: list[str]) -> list[dict]:
    syms = [normalize_symbol(s) for s in symbols][:20]
    j = await _get(f"{Q1}/v7/finance/spark?symbols={','.join(syms)}&range=1d&interval=1d", ttl=60)
    out = []
    for r in (j.get("spark") or {}).get("result") or []:
        m = ((r.get("response") or [{}])[0]).get("meta") or {}
        p, pc = m.get("regularMarketPrice"), m.get("chartPreviousClose") or m.get("previousClose")
        if p is None:
            continue
        out.append({"symbol": r["symbol"], "name": m.get("longName") or m.get("shortName"), "price": p, "prev_close": pc,
                    "change_pct": round((p / pc - 1) * 100, 2) if pc else None, "day_high": m.get("regularMarketDayHigh"),
                    "day_low": m.get("regularMarketDayLow"), "volume": m.get("regularMarketVolume"),
                    "week52_high": m.get("fiftyTwoWeekHigh"), "week52_low": m.get("fiftyTwoWeekLow"),
                    "price_time": _iso(m.get("regularMarketTime")), "delay_minutes": 15, "data_class": "delayed", "source": SOURCE})
    return out


async def search(query: str) -> list[dict]:
    j = await _get(f"{Q1}/v1/finance/search?q={quote(query)}&quotesCount=10&newsCount=0", ttl=3600)
    return [{"symbol": x["symbol"], "name": x.get("longname") or x.get("shortname"), "type": x.get("quoteType")}
            for x in j.get("quotes", []) if str(x.get("symbol", "")).endswith((".NS", ".BO")) or str(x.get("symbol", "")).startswith("^")]


async def news(query: str, count: int = 10) -> list[dict]:
    j = await _get(f"{Q1}/v1/finance/search?q={quote(query)}&quotesCount=0&newsCount={count}", ttl=600)
    return [{"title": n.get("title"), "publisher": n.get("publisher"), "link": n.get("link"),
             "date": _iso(n.get("providerPublishTime")), "source": "news via " + SOURCE, "data_class": "news_publication"}
            for n in j.get("news", [])]
