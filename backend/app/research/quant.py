"""Deterministic technical, quantitative and risk calculations (numpy). No LLM arithmetic."""
from __future__ import annotations

import numpy as np


def _ema(x: np.ndarray, n: int) -> np.ndarray:
    k, out = 2 / (n + 1), np.empty(len(x))
    out[0] = x[0]
    for i in range(1, len(x)):
        out[i] = x[i] * k + out[i - 1] * (1 - k)
    return out


def _wilder(x: np.ndarray, n: int) -> np.ndarray:
    out = np.full(len(x), np.nan)
    if len(x) < n:
        return out
    out[n - 1] = x[:n].mean()
    for i in range(n, len(x)):
        out[i] = (out[i - 1] * (n - 1) + x[i]) / n
    return out


def arrays(candles: list[dict]) -> dict[str, np.ndarray]:
    return {k: np.array([c[k] for c in candles], float) for k in ("o", "h", "l", "c", "v", "t")}


def technicals(candles: list[dict], index_candles: list[dict] | None = None) -> dict:
    a = arrays(candles)
    c, h, l, v = a["c"], a["h"], a["l"], a["v"]
    n = len(c)
    if n < 60:
        raise ValueError("need at least 60 sessions")
    d = np.diff(c)
    au, ad = _wilder(np.clip(d, 0, None), 14), _wilder(np.clip(-d, 0, None), 14)
    rsi = float(100 - 100 / (1 + au[-1] / ad[-1])) if ad[-1] else 100.0
    macd = _ema(c, 12) - _ema(c, 26)
    sig = _ema(macd, 9)
    tr = np.maximum(h[1:] - l[1:], np.maximum(abs(h[1:] - c[:-1]), abs(l[1:] - c[:-1])))
    atr = float(_wilder(tr, 14)[-1])
    up, dn = h[1:] - h[:-1], l[:-1] - l[1:]
    pdm, ndm = np.where((up > dn) & (up > 0), up, 0), np.where((dn > up) & (dn > 0), dn, 0)
    trs = _wilder(tr, 14)
    pdi, ndi = 100 * _wilder(pdm, 14) / trs, 100 * _wilder(ndm, 14) / trs
    dx = 100 * abs(pdi - ndi) / np.where(pdi + ndi == 0, 1, pdi + ndi)
    adx = float(_wilder(dx[~np.isnan(dx)], 14)[-1])
    m20, s20 = c[-20:].mean(), c[-20:].std()
    sma = {k: (float(c[-k:].mean()) if n >= k else None) for k in (20, 50, 200)}
    ema = {k: float(_ema(c, k)[-1]) for k in (9, 21, 50)}
    tp = (h + l + c) / 3
    vwap20 = float((tp[-20:] * v[-20:]).sum() / v[-20:].sum()) if v[-20:].sum() else None
    # support / resistance from clustered swing points over the last year
    lv = []
    w = 3
    seg_h, seg_l = h[-250:], l[-250:]
    for i in range(w, len(seg_h) - w):
        if seg_h[i] == seg_h[i - w:i + w + 1].max():
            lv.append(seg_h[i])
        if seg_l[i] == seg_l[i - w:i + w + 1].min():
            lv.append(seg_l[i])
    lv.sort()
    clusters: list[list[float]] = []
    for x in lv:
        if clusters and abs(x - np.mean(clusters[-1])) <= c[-1] * 0.012:
            clusters[-1].append(x)
        else:
            clusters.append([x])
    levels = [(float(np.mean(g)), len(g)) for g in clusters if len(g) >= 2]
    supports = sorted([lvl for lvl in levels if lvl[0] < c[-1]], key=lambda z: -z[0])[:3]
    resistances = sorted([lvl for lvl in levels if lvl[0] > c[-1]], key=lambda z: z[0])[:3]
    hi55, lo55 = h[-56:-1].max(), l[-56:-1].min()
    rs = None
    if index_candles and len(index_candles) > 130:
        ic = arrays(index_candles)["c"]
        rs = {"vs_nifty_3m_pct": round(float((c[-1] / c[-64] - 1) - (ic[-1] / ic[-64] - 1)) * 100, 2),
              "vs_nifty_6m_pct": round(float((c[-1] / c[-127] - 1) - (ic[-1] / ic[-127] - 1)) * 100, 2)}
    s50, s200 = sma[50], sma[200]
    trend_long = "up" if s50 and s200 and s50 > s200 else "down" if s50 and s200 else "unknown"
    return {
        "close": round(float(c[-1]), 2), "sma": {k: _r(x) for k, x in sma.items()}, "ema": {k: _r(x) for k, x in ema.items()},
        "rsi14": _r(rsi), "macd": _r(float(macd[-1])), "macd_signal": _r(float(sig[-1])), "macd_hist": _r(float(macd[-1] - sig[-1])),
        "macd_cross_recent": bool((macd[-1] - sig[-1]) * (macd[-4] - sig[-4]) < 0),
        "adx14": _r(adx), "plus_di": _r(float(pdi[-1])), "minus_di": _r(float(ndi[-1])), "atr14": _r(atr), "atr_pct": _r(atr / c[-1] * 100),
        "bollinger": {"upper": _r(m20 + 2 * s20), "mid": _r(m20), "lower": _r(m20 - 2 * s20), "pct_b": _r((c[-1] - (m20 - 2 * s20)) / (4 * s20) if s20 else 0.5)},
        "vwap_20d": _r(vwap20), "volume_ratio_20d": _r(float(v[-1] / v[-20:].mean())) if v[-20:].mean() else None,
        "trend": {"short": "up" if c[-1] > sma[20] else "down", "medium": "up" if s50 and c[-1] > s50 else "down", "long": trend_long},
        "breakout_55d": bool(c[-1] > hi55), "breakdown_55d": bool(c[-1] < lo55), "high_55d": _r(float(hi55)), "low_55d": _r(float(lo55)),
        "supports": [{"level": _r(x), "touches": t} for x, t in supports], "resistances": [{"level": _r(x), "touches": t} for x, t in resistances],
        "relative_strength": rs,
        "method": "numpy over adjusted daily OHLCV: Wilder RSI/ATR/ADX, EMA(12,26,9) MACD, 20d Bollinger(2σ), 20d VWAP, fractal S/R clusters (1.2% band, ≥2 touches)",
    }


def risk(candles: list[dict], index_candles: list[dict] | None = None) -> dict:
    a = arrays(candles)
    c, v = a["c"], a["v"]
    r = np.diff(np.log(c))[-252:]
    yr = c[-252:]
    mdd = float(((yr / np.maximum.accumulate(yr)) - 1).min())
    beta = corr = None
    if index_candles:
        ix = {int(x["t"] // 86400): x["c"] for x in index_candles}
        pairs = [(x["c"], ix[int(x["t"] // 86400)]) for x in candles[-260:] if int(x["t"] // 86400) in ix]
        if len(pairs) > 60:
            ps, pi = np.array([p[0] for p in pairs]), np.array([p[1] for p in pairs])
            rs_, ri = np.diff(np.log(ps)), np.diff(np.log(pi))
            beta = float(np.cov(rs_, ri)[0, 1] / ri.var(ddof=1))
            corr = float(np.corrcoef(rs_, ri)[0, 1])
    gaps = np.abs(a["o"][1:] / c[:-1] - 1)[-252:]
    adv_value = float((c[-20:] * v[-20:]).mean())
    vol = float(r.std(ddof=1) * np.sqrt(252))
    return {
        "volatility_annual_pct": _r(vol * 100), "max_drawdown_1y_pct": _r(mdd * 100),
        "var95_1d_pct": _r(float(np.percentile(r, 5)) * 100), "cvar95_1d_pct": _r(float(r[r <= np.percentile(r, 5)].mean()) * 100),
        "beta_vs_nifty": _r(beta), "corr_vs_nifty": _r(corr),
        "gap_risk_p95_pct": _r(float(np.percentile(gaps, 95)) * 100), "avg_daily_traded_value_inr": round(adv_value),
        "liquidity": "high" if adv_value > 1e9 else "medium" if adv_value > 1e8 else "low",
        "level": "very high" if vol > 0.5 else "high" if vol > 0.35 else "moderate" if vol > 0.2 else "low",
        "method": "252-session log returns; historical VaR/CVaR; beta/corr vs NIFTY 50 on matched dates; 20-session average traded value",
    }


def _r(x, d: int = 2):
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), d)
