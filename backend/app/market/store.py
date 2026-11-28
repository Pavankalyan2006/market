"""Local historical market-data store (SQLite; swap for PostgreSQL/Timescale via the same interface later).

Tables
  instruments(symbol PK, name, kind, sector, cap, exchange)
  prices(symbol, date, o, h, l, c, v, source, fetched_at, PK(symbol,date))   -- split/dividend-adjusted daily OHLCV
  ingest_log(id, symbol, started_at, rows_new, status, error)
Every row records its source and fetch time (provenance). Data is end-of-day / delayed, never labelled live.
"""
from __future__ import annotations

import asyncio
import sqlite3
import threading
from datetime import datetime, timedelta, timezone

import numpy as np

from ..core.config import get_settings
from ..market_data import yahoo
from .universe import UNIVERSE

SECTOR_INDICES = {
    "NIFTY BANK": "^NSEBANK", "NIFTY FIN SERVICE": "NIFTY_FIN_SERVICE.NS", "NIFTY IT": "^CNXIT", "NIFTY AUTO": "^CNXAUTO",
    "NIFTY PHARMA": "^CNXPHARMA", "NIFTY FMCG": "^CNXFMCG", "NIFTY METAL": "^CNXMETAL", "NIFTY REALTY": "^CNXREALTY", "NIFTY ENERGY": "^CNXENERGY",
}
BROAD_INDICES = {"NIFTY 50": "^NSEI", "NIFTY 100": "^CNX100", "NIFTY 200": "^CNX200", "NIFTY 500": "^CRSLDX", "NIFTY NEXT 50": "^NSMIDCP",
                 "SENSEX": "^BSESN", "INDIA VIX": "^INDIAVIX"}
NO_HISTORY = {"NIFTY MIDCAP 100": "NIFTY_MIDCAP_100.NS", "NIFTY SMALLCAP 100": "^CNXSC"}   # provider returns quote only
MACRO = {"USD/INR": "USDINR=X", "Brent crude (USD)": "BZ=F", "WTI crude (USD)": "CL=F", "Gold (USD/oz)": "GC=F", "Silver (USD/oz)": "SI=F",
         "US 10Y yield (%)": "^TNX", "US 3M yield (%)": "^IRX", "S&P 500": "^GSPC", "Nasdaq": "^IXIC", "Nikkei 225": "^N225", "Hang Seng": "^HSI"}
_lock = threading.Lock()


def _conn() -> sqlite3.Connection:
    p = get_settings().data_dir / "market.db"
    c = sqlite3.connect(p, check_same_thread=False)
    c.execute("PRAGMA journal_mode=WAL")
    c.executescript("""
    CREATE TABLE IF NOT EXISTS instruments(symbol TEXT PRIMARY KEY, name TEXT, kind TEXT, sector TEXT, cap TEXT, exchange TEXT);
    CREATE TABLE IF NOT EXISTS prices(symbol TEXT, date TEXT, o REAL, h REAL, l REAL, c REAL, v REAL, source TEXT, fetched_at TEXT, PRIMARY KEY(symbol, date));
    CREATE INDEX IF NOT EXISTS ix_prices_date ON prices(date);
    CREATE TABLE IF NOT EXISTS ingest_log(id INTEGER PRIMARY KEY AUTOINCREMENT, symbol TEXT, started_at TEXT, rows_new INTEGER, status TEXT, error TEXT);
    """)
    return c


def all_instruments() -> list[tuple[str, str, str, str | None, str | None]]:
    out = [(s, n, "equity", sec, cap) for s, n, sec, cap in UNIVERSE]
    out += [(s, n, "sector_index", n, None) for n, s in SECTOR_INDICES.items()]
    out += [(s, n, "index", None, None) for n, s in BROAD_INDICES.items()]
    out += [(s, n, "macro", None, None) for n, s in MACRO.items()]
    return out


def _ist_date(ts: float) -> str:
    return (datetime.fromtimestamp(ts, tz=timezone.utc) + timedelta(hours=5, minutes=30)).date().isoformat()


async def ingest(symbols: list[str] | None = None, concurrency: int = 4) -> dict:
    """Incremental ingest: full 5y history on first load, last 1 month afterwards (upsert, idempotent)."""
    inst = all_instruments()
    if symbols:
        inst = [i for i in inst if i[0] in symbols]
    with _lock:
        c = _conn()
        c.executemany("INSERT OR REPLACE INTO instruments VALUES (?,?,?,?,?,?)",
                      [(s, n, k, sec, cap, "NSE" if s.endswith(".NS") or s.startswith("^NSE") or s.startswith("^CNX") or s.startswith("NIFTY") else "BSE" if s == "^BSESN" else "GLOBAL") for s, n, k, sec, cap in inst])
        have = dict(c.execute("SELECT symbol, MAX(date) FROM prices GROUP BY symbol").fetchall())
        c.commit()
        c.close()
    sem = asyncio.Semaphore(concurrency)
    results = {"ok": 0, "failed": 0, "rows_new": 0, "errors": []}

    async def one(sym: str) -> None:
        async with sem:
            started = datetime.now(timezone.utc).isoformat()
            try:
                ch = await yahoo.chart(sym, "1mo" if have.get(sym) else "5y", "1d")
                now = datetime.now(timezone.utc).isoformat()
                rows = [(sym, _ist_date(x["t"]), x["o"], x["h"], x["l"], x["c"], x["v"], ch["source"], now) for x in ch["candles"]]
                with _lock:
                    c = _conn()
                    before = c.execute("SELECT COUNT(*) FROM prices WHERE symbol=?", (sym,)).fetchone()[0]
                    c.executemany("INSERT OR REPLACE INTO prices VALUES (?,?,?,?,?,?,?,?,?)", rows)
                    after = c.execute("SELECT COUNT(*) FROM prices WHERE symbol=?", (sym,)).fetchone()[0]
                    c.execute("INSERT INTO ingest_log(symbol, started_at, rows_new, status) VALUES (?,?,?,?)", (sym, started, after - before, "ok"))
                    c.commit()
                    c.close()
                results["ok"] += 1
                results["rows_new"] += after - before
            except Exception as e:
                with _lock:
                    c = _conn()
                    c.execute("INSERT INTO ingest_log(symbol, started_at, rows_new, status, error) VALUES (?,?,?,?,?)", (sym, started, 0, "failed", str(e)[:200]))
                    c.commit()
                    c.close()
                results["failed"] += 1
                results["errors"].append(f"{sym}: {type(e).__name__}")

    await asyncio.gather(*[one(i[0]) for i in inst])
    return results


def history(symbol: str, start: str | None = None) -> list[dict]:
    with _lock:
        c = _conn()
        q = "SELECT date,o,h,l,c,v FROM prices WHERE symbol=?" + (" AND date>=?" if start else "") + " ORDER BY date"
        rows = c.execute(q, (symbol, start) if start else (symbol,)).fetchall()
        c.close()
    return [{"date": d, "t": datetime.fromisoformat(d).replace(tzinfo=timezone.utc).timestamp(), "o": o, "h": h, "l": l, "c": cl, "v": v} for d, o, h, l, cl, v in rows]


def closes_frame(symbols: list[str], start: str | None = None) -> tuple[list[str], dict[str, np.ndarray]]:
    """Aligned close matrix on the union of dates (NaN where missing)."""
    data = {s: {r["date"]: r["c"] for r in history(s, start)} for s in symbols}
    dates = sorted(set().union(*[set(d) for d in data.values()])) if data else []
    return dates, {s: np.array([d.get(x, np.nan) for x in dates], float) for s, d in data.items()}


def instruments(kind: str | None = None) -> list[dict]:
    with _lock:
        c = _conn()
        rows = c.execute("SELECT symbol,name,kind,sector,cap,exchange FROM instruments" + (" WHERE kind=?" if kind else ""), (kind,) if kind else ()).fetchall()
        c.close()
    return [dict(zip(("symbol", "name", "kind", "sector", "cap", "exchange"), r)) for r in rows]


def quality_report() -> dict:
    """Freshness, coverage, gaps vs the NIFTY trading calendar, zero-volume days and suspicious jumps per instrument."""
    with _lock:
        c = _conn()
        cal = [r[0] for r in c.execute("SELECT date FROM prices WHERE symbol='^NSEI' ORDER BY date")]
        stats = c.execute("SELECT p.symbol, i.kind, COUNT(*), MIN(date), MAX(date), SUM(CASE WHEN v=0 THEN 1 ELSE 0 END), MAX(fetched_at) "
                          "FROM prices p LEFT JOIN instruments i ON i.symbol=p.symbol GROUP BY p.symbol").fetchall()
        last_log = dict(c.execute("SELECT symbol, status FROM ingest_log WHERE id IN (SELECT MAX(id) FROM ingest_log GROUP BY symbol)").fetchall())
        c.close()
    latest = cal[-1] if cal else None
    calset = set(cal)
    out = []
    for sym, kind, n, first, last, zero_v, fetched in stats:
        hist = history(sym)
        cl = np.array([x["c"] for x in hist])
        jumps = int((np.abs(np.diff(np.log(cl))) > 0.2).sum()) if len(cl) > 1 else 0
        gaps = len([d for d in cal if d >= first and d <= last and d not in {x["date"] for x in hist}]) if kind in ("equity", "sector_index", "index") and cal else None
        stale_days = (datetime.fromisoformat(latest) - datetime.fromisoformat(last)).days if latest and kind != "macro" else None
        out.append({"symbol": sym, "kind": kind, "rows": n, "first": first, "last": last, "zero_volume_days": zero_v if kind == "equity" else None,
                    "missing_trading_days": gaps, "suspicious_jumps_gt20pct": jumps, "stale_vs_nifty_days": stale_days, "last_fetch": fetched,
                    "last_ingest": last_log.get(sym), "ok": (stale_days is None or stale_days <= 3) and (gaps is None or gaps <= 5) and last_log.get(sym) != "failed"})
    return {"latest_trading_day": latest, "calendar": "NIFTY 50 trading days (provider)", "instruments": len(out),
            "problems": [r for r in out if not r["ok"]], "rows": out, "no_history_available": list(NO_HISTORY.keys()),
            "data_class": "end_of_day (adjusted), unofficial source, personal use", "checked_at": datetime.now(timezone.utc).isoformat()}
