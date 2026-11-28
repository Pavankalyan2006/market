"""Market regime, sector rotation and scanner engines (deterministic; computed from the local price store)."""
from __future__ import annotations

from datetime import datetime, timezone

import numpy as np

from ..research import quant
from . import store
from .universe import UNIVERSE

WINDOWS = {"1d": 1, "1w": 5, "1m": 21, "3m": 63, "6m": 126, "1y": 252}


def _ret(c: np.ndarray, n: int) -> float | None:
    c = c[~np.isnan(c)]
    return float((c[-1] / c[-1 - n] - 1) * 100) if len(c) > n else None


def _sma(c: np.ndarray, n: int) -> float | None:
    c = c[~np.isnan(c)]
    return float(c[-n:].mean()) if len(c) >= n else None


# ---------------- market regime ----------------
def regime_at(nifty: np.ndarray, members: dict[str, np.ndarray], vix: np.ndarray | None, k: int) -> dict:
    """Regime using only data up to index k (point-in-time; used for history and today)."""
    c = nifty[:k + 1]
    s50, s200 = c[-50:].mean(), c[-200:].mean()
    s50_prev = c[-70:-20].mean()
    trend = (1 if c[-1] > s200 else -1) + (1 if s50 > s200 else -1) + (1 if c[-1] > s50 else -1) + (1 if s50 > s50_prev else -1)
    above50 = [m[k] > np.nanmean(m[k - 49:k + 1]) for m in members.values() if not np.isnan(m[k]) and np.sum(~np.isnan(m[k - 49:k + 1])) >= 45]
    above200 = [m[k] > np.nanmean(m[k - 199:k + 1]) for m in members.values() if not np.isnan(m[k]) and np.sum(~np.isnan(m[k - 199:k + 1])) >= 180]
    b50 = float(np.mean(above50)) if above50 else np.nan
    b200 = float(np.mean(above200)) if above200 else np.nan
    r = np.diff(np.log(c[-253:]))
    vol20 = float(r[-20:].std() * np.sqrt(252) * 100)
    vol_med = float(np.median([r[i - 20:i].std() for i in range(20, len(r))]) * np.sqrt(252) * 100) if len(r) > 40 else vol20
    v = float(vix[k]) if vix is not None and not np.isnan(vix[k]) else None
    high_vol = (v is not None and v > 22) or vol20 > 1.6 * vol_med
    if high_vol:
        label = "High volatility"
    elif trend >= 3 and b50 >= 0.6:
        label = "Strong bullish"
    elif trend <= -3 and b50 <= 0.35:
        label = "Strong bearish"
    elif trend >= 2 and b50 >= 0.45:
        label = "Weak bullish"
    elif trend <= -2 and b50 <= 0.55:
        label = "Weak bearish"
    elif abs(trend) <= 1 and 0.35 <= b50 <= 0.65:
        label = "Sideways"
    else:
        label = "Uncertain / transition"
    return {"label": label, "trend_score": int(trend), "breadth_above_50dma": None if np.isnan(b50) else round(b50, 3),
            "breadth_above_200dma": None if np.isnan(b200) else round(b200, 3), "nifty_vol20_pct": round(vol20, 1), "nifty_vol20_median_1y_pct": round(vol_med, 1),
            "india_vix": None if v is None else round(v, 2), "nifty": round(float(c[-1]), 1), "sma50": round(float(s50), 1), "sma200": round(float(s200), 1)}


def market_regime() -> dict:
    syms = [u[0] for u in UNIVERSE]
    dates, cl = store.closes_frame(["^NSEI", "^INDIAVIX", "^GSPC", *syms], start=None)
    nifty_full = cl["^NSEI"]
    keep = ~np.isnan(nifty_full)                                 # align everything to NIFTY trading days
    dates = [d for d, k in zip(dates, keep) if k]
    nifty = nifty_full[keep]
    vix = cl["^INDIAVIX"][keep]
    members = {s: cl[s][keep] for s in syms if s in cl}
    if len(nifty) < 260:
        raise RuntimeError("not enough NIFTY history in the store; run market-data refresh")
    k = len(nifty) - 1
    now = regime_at(nifty, members, vix, k)
    adv = sum(1 for m in members.values() if not np.isnan(m[k]) and not np.isnan(m[k - 1]) and m[k] > m[k - 1])
    dec = sum(1 for m in members.values() if not np.isnan(m[k]) and not np.isnan(m[k - 1]) and m[k] < m[k - 1])
    rets = np.array([np.diff(np.log(m[k - 60:k + 1])) for m in members.values() if np.sum(np.isnan(m[k - 60:k + 1])) == 0])
    avg_corr = None
    if len(rets) > 5:
        cm = np.corrcoef(rets)
        avg_corr = round(float(cm[np.triu_indices_from(cm, 1)].mean()), 3)
    spx = cl["^GSPC"][keep]
    history = []
    for kk in range(max(260, k - 250), k + 1, 5):               # point-in-time regime history (weekly samples)
        history.append({"date": dates[kk], **{x: y for x, y in regime_at(nifty, members, vix, kk).items() if x in ("label", "trend_score", "breadth_above_50dma")}})
    # conditional (not causal) forward NIFTY 20-session returns by regime over the sampled history
    fwd: dict[str, list] = {}
    for kk in range(260, k - 20, 5):
        lab = regime_at(nifty, members, vix, kk)["label"]
        fwd.setdefault(lab, []).append(float(nifty[kk + 20] / nifty[kk] - 1) * 100)
    conditional = {lab: {"samples": len(v), "median_fwd20_pct": round(float(np.median(v)), 2), "pct_positive": round(float(np.mean(np.array(v) > 0)), 2)} for lab, v in fwd.items()}
    conflicts = []
    if now["trend_score"] > 0 and (now["breadth_above_50dma"] or 0) < 0.45:
        conflicts.append("Index trend is positive but fewer than 45% of stocks are above their 50-day average (narrow participation).")
    if now["trend_score"] < 0 and (now["breadth_above_50dma"] or 0) > 0.55:
        conflicts.append("Index trend is negative but most stocks remain above their 50-day average.")
    if adv and dec and (adv > dec) != (now["trend_score"] > 0):
        conflicts.append(f"Latest session breadth ({adv} up / {dec} down) points the other way from the trend.")
    return {
        "as_of": dates[k], "regime": now["label"], "evidence": now, "advance_decline_last_session": {"advancers": adv, "decliners": dec, "universe": len(members)},
        "avg_pairwise_corr_60d": avg_corr, "sp500_1m_pct": _ret(spx, 21), "conflicting_indicators": conflicts,
        "invalidation": {"bullish_regimes": f"NIFTY closes below its 200-day average ({now['sma200']}) or breadth above 50-DMA falls below 35%",
                         "bearish_regimes": f"NIFTY reclaims its 50-day average ({now['sma50']}) with breadth above 55%"},
        "history": history, "conditional_forward_returns_by_regime": conditional,
        "method": "Rules: trend score (price vs 50/200 DMA, 50 vs 200 DMA, 50-DMA slope) + breadth (% of 95-stock universe above 50-DMA) + volatility (India VIX > 22 or NIFTY 20d vol > 1.6× 1y median). Point-in-time; universe is today's list (survivorship bias).",
        "data_class": "end_of_day",
    }


# ---------------- sector rotation ----------------
def sector_rotation() -> dict:
    names = list(store.SECTOR_INDICES)
    syms = list(store.SECTOR_INDICES.values())
    dates, cl = store.closes_frame(["^NSEI", *syms, *[u[0] for u in UNIVERSE]])
    nifty = cl["^NSEI"]
    keep = ~np.isnan(nifty)
    nifty = nifty[keep]
    by_sector: dict[str, list[str]] = {}
    for s, n, sec, cap in UNIVERSE:
        by_sector.setdefault(sec, []).append(s)
    map_members = {"NIFTY BANK": ["Banks"], "NIFTY FIN SERVICE": ["Banks", "Financial Services", "Insurance"], "NIFTY IT": ["IT"], "NIFTY AUTO": ["Auto"],
                   "NIFTY PHARMA": ["Pharma & Healthcare"], "NIFTY FMCG": ["FMCG"], "NIFTY METAL": ["Metals & Mining"], "NIFTY REALTY": ["Real Estate"], "NIFTY ENERGY": ["Energy", "Power"]}
    out = []
    for name, sym in zip(names, syms):
        c = cl[sym][keep]
        if np.sum(~np.isnan(c)) < 260:
            out.append({"sector": name, "status": "insufficient_history"})
            continue
        ffill = c.copy()
        for i in range(1, len(ffill)):
            if np.isnan(ffill[i]):
                ffill[i] = ffill[i - 1]
        rets = {w: _ret(ffill, n) for w, n in WINDOWS.items()}
        rs = {w: (None if rets[w] is None else round(rets[w] - _ret(nifty, n), 2)) for w, n in WINDOWS.items()}
        ratio = ffill / nifty
        rs_level = float(ratio[-1] / np.nanmean(ratio[-126:]) * 100)           # >100: outperforming its 6m average relative line
        rs_mom = float(ratio[-1] / ratio[-22] * 100)                            # >100: relative line rising over 1m
        quadrant = "Leading" if rs_level >= 100 and rs_mom >= 100 else "Weakening" if rs_level >= 100 else "Lagging" if rs_mom < 100 else "Improving"
        weekly = ffill[-61::5]
        consistency = float(np.mean(np.diff(weekly) > 0))
        members = [s for sec in map_members.get(name, []) for s in by_sector.get(sec, [])]
        mb = [cl[s][keep] for s in members if s in cl]
        breadth = [m[-1] > np.nanmean(m[-50:]) for m in mb if not np.isnan(m[-1])]
        out.append({
            "sector": name, "symbol": sym, "status": "ok", "level": round(float(ffill[-1]), 2), "returns_pct": {k: None if v is None else round(v, 2) for k, v in rets.items()},
            "relative_strength_vs_nifty_pct": rs, "rs_level": round(rs_level, 2), "rs_momentum": round(rs_mom, 2), "rotation_quadrant": quadrant,
            "trend_consistency_12w": round(consistency, 2), "breadth_above_50dma": round(float(np.mean(breadth)), 2) if breadth else None,
            "members_in_universe": len(mb), "breakout_55d": bool(ffill[-1] > np.nanmax(ffill[-56:-1])), "breakdown_55d": bool(ffill[-1] < np.nanmin(ffill[-56:-1])),
            "above_200dma": bool(ffill[-1] > np.nanmean(ffill[-200:])),
        })
    ok = [s for s in out if s.get("status") == "ok"]
    leaders = sorted(ok, key=lambda s: -(s["relative_strength_vs_nifty_pct"]["3m"] or -999))
    return {"as_of": dates[-1] if dates else None, "sectors": out, "leaders_3m": [s["sector"] for s in leaders[:3]], "laggards_3m": [s["sector"] for s in leaders[-3:]],
            "emerging": [s["sector"] for s in ok if s["rotation_quadrant"] == "Improving"], "weakening": [s["sector"] for s in ok if s["rotation_quadrant"] == "Weakening"],
            "method": "Sector index returns vs NIFTY 50; rotation quadrant from relative-strength level (vs 6m mean) and 1m relative momentum; breadth from universe members. Price-based only: does NOT infer fund flows.",
            "unavailable": {"sector earnings growth / valuation": "needs licensed fundamentals", "sector index volume": "not provided for indices by the source"}}


# ---------------- scanner ----------------
SCANS = ["breakouts", "breakdowns", "ma_crossover", "rsi_momentum", "macd_confirmation", "volume_expansion", "relative_strength", "trend_reversal",
         "support_test", "low_volatility", "risk"]
UNAVAILABLE_SCANS = {"fundamental": "Needs licensed fundamentals (revenue, margins, ROE/ROCE, cash flow).",
                     "valuation": "Needs licensed fundamentals (P/E, P/B, EV/EBITDA history and peers).",
                     "event": "Needs a verified corporate-announcements feed (NSE/BSE filings)."}
_scan_cache: dict = {"at": None, "rows": None}


def _scan_rows() -> list[dict]:
    if _scan_cache["rows"] is not None and _scan_cache["at"] and (datetime.now(timezone.utc) - _scan_cache["at"]).seconds < 900:
        return _scan_cache["rows"]
    nifty = store.history("^NSEI")
    rows = []
    for sym, name, sector, cap in UNIVERSE:
        h = store.history(sym)
        if len(h) < 260:
            continue
        try:
            t = quant.technicals(h, nifty)
            rk = quant.risk(h, nifty)
        except Exception:
            continue
        c = np.array([x["c"] for x in h])
        s50s = np.convolve(c, np.ones(50) / 50, "valid")
        s200s = np.convolve(c, np.ones(200) / 200, "valid")
        n = min(len(s50s), len(s200s))
        diff = s50s[-n:] - s200s[-n:]
        cross = next((i for i in range(1, 11) if np.sign(diff[-i]) != np.sign(diff[-i - 1])), None)
        above200 = c[-200:] > 0
        c200 = c[-len(s200s):]
        rev = next((i for i in range(1, 6) if np.sign(c200[-i] - s200s[-i]) != np.sign(c200[-i - 1] - s200s[-i - 1])), None)
        sup = t["supports"][0]["level"] if t["supports"] else None
        rows.append({
            "symbol": sym, "name": name, "sector": sector, "cap": cap, "exchange": "NSE", "price": round(float(c[-1]), 2), "date": h[-1]["date"],
            "change_1d_pct": round(float(c[-1] / c[-2] - 1) * 100, 2), "rsi14": t["rsi14"], "macd_hist": t["macd_hist"], "macd_cross_recent": t["macd_cross_recent"],
            "adx14": t["adx14"], "volume_ratio_20d": t["volume_ratio_20d"], "atr_pct": t["atr_pct"], "trend": t["trend"],
            "rs_3m_vs_nifty_pct": (t["relative_strength"] or {}).get("vs_nifty_3m_pct"), "rs_6m_vs_nifty_pct": (t["relative_strength"] or {}).get("vs_nifty_6m_pct"),
            "breakout_55d": t["breakout_55d"], "breakdown_55d": t["breakdown_55d"], "pct_from_52w_high": round(float(c[-1] / c[-252:].max() - 1) * 100, 2),
            "ma_cross": None if cross is None else ("golden" if diff[-1] > 0 else "death"), "ma_cross_days_ago": cross,
            "sma200_cross": None if rev is None else ("above" if c200[-1] > s200s[-1] else "below"), "support": sup,
            "pct_to_support": None if not sup else round(float(c[-1] / sup - 1) * 100, 2),
            "volatility_pct": rk["volatility_annual_pct"], "max_drawdown_1y_pct": rk["max_drawdown_1y_pct"], "adv_value_inr": rk["avg_daily_traded_value_inr"],
            "liquidity": rk["liquidity"],
        })
    _scan_cache.update(at=datetime.now(timezone.utc), rows=rows)
    return rows


def _match(scan: str, r: dict) -> str | None:
    """Returns the reason the stock matched (shown to the user) or None."""
    if scan == "breakouts" and r["breakout_55d"]:
        return f"Closed above 55-session high; volume {r['volume_ratio_20d']}× average"
    if scan == "breakdowns" and r["breakdown_55d"]:
        return "Closed below 55-session low"
    if scan == "ma_crossover" and r["ma_cross"]:
        return f"{r['ma_cross'].title()} cross (50/200-DMA) {r['ma_cross_days_ago']} sessions ago"
    if scan == "rsi_momentum" and r["rsi14"] and 55 <= r["rsi14"] <= 70 and r["trend"]["medium"] == "up":
        return f"RSI {r['rsi14']} in momentum zone with medium-term uptrend"
    if scan == "macd_confirmation" and r["macd_cross_recent"] and (r["macd_hist"] or 0) > 0:
        return "Fresh bullish MACD cross (last 3 sessions)"
    if scan == "volume_expansion" and (r["volume_ratio_20d"] or 0) >= 2:
        return f"Volume {r['volume_ratio_20d']}× its 20-day average, price {r['change_1d_pct']:+}%"
    if scan == "relative_strength" and (r["rs_3m_vs_nifty_pct"] or -99) > 5 and (r["rs_6m_vs_nifty_pct"] or -99) > 0:
        return f"Outperformed NIFTY by {r['rs_3m_vs_nifty_pct']} pts (3m) and {r['rs_6m_vs_nifty_pct']} pts (6m)"
    if scan == "trend_reversal" and r["sma200_cross"]:
        return f"Crossed {r['sma200_cross']} its 200-DMA in the last 5 sessions"
    if scan == "support_test" and r["pct_to_support"] is not None and 0 <= r["pct_to_support"] <= 2:
        return f"Within {r['pct_to_support']}% of support at {r['support']}"
    if scan == "low_volatility" and (r["volatility_pct"] or 99) < 20:
        return f"Annualised volatility {r['volatility_pct']}%"
    if scan == "risk":
        why = []
        if (r["volatility_pct"] or 0) > 45:
            why.append(f"volatility {r['volatility_pct']}%")
        if r["adv_value_inr"] < 5e7:
            why.append("average traded value below ₹5 cr/day")
        if (r["max_drawdown_1y_pct"] or 0) < -35:
            why.append(f"1y drawdown {r['max_drawdown_1y_pct']}%")
        return "; ".join(why) or None
    return None


def scan(kind: str, *, sector: str | None = None, cap: str | None = None, min_price: float | None = None, max_price: float | None = None,
         min_adv_cr: float | None = None, sort: str = "rs_3m_vs_nifty_pct", page: int = 1, page_size: int = 25) -> dict:
    if kind in UNAVAILABLE_SCANS:
        return {"scan": kind, "status": "unavailable", "reason": UNAVAILABLE_SCANS[kind], "results": [], "total": 0}
    if kind not in SCANS:
        raise ValueError(f"unknown scan '{kind}'")
    rows = []
    for r in _scan_rows():
        if sector and r["sector"] != sector or cap and r["cap"] != cap or min_price and r["price"] < min_price or max_price and r["price"] > max_price:
            continue
        if min_adv_cr and r["adv_value_inr"] < min_adv_cr * 1e7:
            continue
        why = _match(kind, r)
        if why:
            rows.append({**r, "reason": why, "invalidation": f"Close below {r['support']}" if r["support"] and kind not in ("breakdowns", "risk") else None})
    rows.sort(key=lambda x: -(x.get(sort) or -1e9) if isinstance(x.get(sort), (int, float)) else 0)
    total = len(rows)
    rows = rows[(page - 1) * page_size: page * page_size]
    return {"scan": kind, "status": "ok", "total": total, "page": page, "page_size": page_size, "results": rows,
            "universe_size": len(_scan_rows()), "data_as_of": max((r["date"] for r in _scan_rows()), default=None),
            "filters": {"sector": sector, "cap": cap, "min_price": min_price, "max_price": max_price, "min_adv_cr": min_adv_cr, "sort": sort},
            "note": "Technical criteria only, computed from end-of-day data. A scan match is a research lead, not a recommendation."}
