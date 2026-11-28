"""Fundamentals from Yahoo quoteSummary (development source; often rate-limited, personal use only).

Returns None (never invented values) when unavailable; callers must mark the analysis as data-limited.
"""
from __future__ import annotations

import asyncio
import time
from typing import Any

import httpx

SOURCE = "Yahoo Finance quoteSummary (unofficial; personal use)"
_UA = {"User-Agent": "MarketMind/0.2 (personal research)", "Accept": "application/json"}
_state: dict[str, Any] = {"crumb": None, "at": 0.0, "client": None}
_cache: dict[str, tuple[float, Any]] = {}


def _client() -> httpx.AsyncClient:
    if _state["client"] is None:
        _state["client"] = httpx.AsyncClient(timeout=15, headers=_UA, follow_redirects=True)
    return _state["client"]


async def _crumb() -> str | None:
    if _state["crumb"] and time.time() - _state["at"] < 1800:
        return _state["crumb"]
    c = _client()
    try:
        await c.get("https://fc.yahoo.com")
    except httpx.HTTPError:
        pass
    r = await c.get("https://query1.finance.yahoo.com/v1/test/getcrumb")
    t = r.text.strip()
    if r.status_code == 200 and t and len(t) < 40 and " " not in t and not t.startswith("<"):
        _state.update(crumb=t, at=time.time())
        return t
    return None


def _raw(x: Any) -> Any:
    return x.get("raw") if isinstance(x, dict) else x


async def fundamentals(symbol: str) -> dict | None:
    hit = _cache.get(symbol)
    if hit and time.time() - hit[0] < 6 * 3600:
        return hit[1]
    modules = ("assetProfile,summaryDetail,defaultKeyStatistics,financialData,majorHoldersBreakdown,"
               "incomeStatementHistory,incomeStatementHistoryQuarterly,cashflowStatementHistory,balanceSheetHistory,calendarEvents")
    for attempt in range(3):
        crumb = await _crumb()
        if not crumb:
            await asyncio.sleep(1.5 * (attempt + 1))
            continue
        r = await _client().get(f"https://query2.finance.yahoo.com/v10/finance/quoteSummary/{symbol}", params={"modules": modules, "crumb": crumb})
        if r.status_code in (401, 429):
            _state["crumb"] = None
            await asyncio.sleep(1.5 * (attempt + 1))
            continue
        if r.status_code != 200:
            return None
        res = (r.json().get("quoteSummary") or {}).get("result") or []
        if not res:
            return None
        q = res[0]
        ap, sd, ks, fd = q.get("assetProfile", {}), q.get("summaryDetail", {}), q.get("defaultKeyStatistics", {}), q.get("financialData", {})
        inc = q.get("incomeStatementHistory", {}).get("incomeStatementHistory", [])
        incq = q.get("incomeStatementHistoryQuarterly", {}).get("incomeStatementHistory", [])
        cfs = q.get("cashflowStatementHistory", {}).get("cashflowStatements", [])
        bs = q.get("balanceSheetHistory", {}).get("balanceSheetStatements", [])
        earn = ((q.get("calendarEvents") or {}).get("earnings") or {}).get("earningsDate") or []
        out = {
            "sector": ap.get("sector"), "industry": ap.get("industry"), "summary": ap.get("longBusinessSummary"),
            "employees": ap.get("fullTimeEmployees"), "website": ap.get("website"),
            "market_cap": _raw(sd.get("marketCap")), "pe": _raw(sd.get("trailingPE")), "forward_pe": _raw(sd.get("forwardPE")),
            "pb": _raw(ks.get("priceToBook")), "ev_to_ebitda": _raw(ks.get("enterpriseToEbitda")), "ps": _raw(sd.get("priceToSalesTrailing12Months")),
            "eps_ttm": _raw(ks.get("trailingEps")), "dividend_yield": _raw(sd.get("dividendYield")), "beta": _raw(sd.get("beta")),
            "revenue_growth": _raw(fd.get("revenueGrowth")), "earnings_growth": _raw(fd.get("earningsGrowth")),
            "gross_margin": _raw(fd.get("grossMargins")), "operating_margin": _raw(fd.get("operatingMargins")), "profit_margin": _raw(fd.get("profitMargins")),
            "roe": _raw(fd.get("returnOnEquity")), "roa": _raw(fd.get("returnOnAssets")), "debt_to_equity": _raw(fd.get("debtToEquity")),
            "current_ratio": _raw(fd.get("currentRatio")), "free_cashflow": _raw(fd.get("freeCashflow")), "operating_cashflow": _raw(fd.get("operatingCashflow")),
            "total_revenue": _raw(fd.get("totalRevenue")), "ebitda": _raw(fd.get("ebitda")), "total_debt": _raw(fd.get("totalDebt")), "total_cash": _raw(fd.get("totalCash")),
            "target_mean": _raw(fd.get("targetMeanPrice")), "recommendation": fd.get("recommendationKey"), "analyst_count": _raw(fd.get("numberOfAnalystOpinions")),
            "insiders_pct": _raw(q.get("majorHoldersBreakdown", {}).get("insidersPercentHeld")),
            "institutions_pct": _raw(q.get("majorHoldersBreakdown", {}).get("institutionsPercentHeld")),
            "annual": [{"end": (x.get("endDate") or {}).get("fmt"), "revenue": _raw(x.get("totalRevenue")), "net_income": _raw(x.get("netIncome")),
                        "operating_income": _raw(x.get("operatingIncome"))} for x in inc],
            "quarterly": [{"end": (x.get("endDate") or {}).get("fmt"), "revenue": _raw(x.get("totalRevenue")), "net_income": _raw(x.get("netIncome"))} for x in incq],
            "cashflow": [{"end": (x.get("endDate") or {}).get("fmt"), "operating_cf": _raw(x.get("totalCashFromOperatingActivities")),
                          "capex": _raw(x.get("capitalExpenditures"))} for x in cfs],
            "balance": [{"end": (x.get("endDate") or {}).get("fmt"), "total_assets": _raw(x.get("totalAssets")), "equity": _raw(x.get("totalStockholderEquity")),
                         "current_liabilities": _raw(x.get("totalCurrentLiabilities"))} for x in bs],
            "next_earnings_ts": _raw(earn[0]) if earn else None,
            "source": SOURCE,
        }
        _cache[symbol] = (time.time(), out)
        return out
    return None
