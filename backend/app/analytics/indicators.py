"""Deterministic numerical indicators (numpy). The LLM never does arithmetic on prices; it reads these results."""
from __future__ import annotations

import numpy as np


def sma(x: np.ndarray, n: int) -> float | None:
    return float(x[-n:].mean()) if len(x) >= n else None


def ema_series(x: np.ndarray, n: int) -> np.ndarray:
    k = 2 / (n + 1)
    out = np.empty_like(x, dtype=float)
    out[0] = x[0]
    for i in range(1, len(x)):
        out[i] = x[i] * k + out[i - 1] * (1 - k)
    return out


def rsi(c: np.ndarray, n: int = 14) -> float | None:
    if len(c) <= n:
        return None
    d = np.diff(c)
    up, dn = np.clip(d, 0, None), np.clip(-d, 0, None)
    au, ad = up[:n].mean(), dn[:n].mean()
    for i in range(n, len(d)):
        au = (au * (n - 1) + up[i]) / n
        ad = (ad * (n - 1) + dn[i]) / n
    return 100.0 if ad == 0 else float(100 - 100 / (1 + au / ad))


def atr(h: np.ndarray, l: np.ndarray, c: np.ndarray, n: int = 14) -> float | None:
    if len(c) <= n:
        return None
    tr = np.maximum(h[1:] - l[1:], np.maximum(abs(h[1:] - c[:-1]), abs(l[1:] - c[:-1])))
    a = tr[:n].mean()
    for x in tr[n:]:
        a = (a * (n - 1) + x) / n
    return float(a)


def summary(candles: list[dict]) -> dict:
    """Technical snapshot computed from adjusted daily candles."""
    if len(candles) < 30:
        raise ValueError("Need at least 30 sessions of history")
    c = np.array([x["c"] for x in candles], float)
    h = np.array([x["h"] for x in candles], float)
    l = np.array([x["l"] for x in candles], float)
    v = np.array([x["v"] for x in candles], float)
    macd_line = ema_series(c, 12) - ema_series(c, 26)
    signal = ema_series(macd_line, 9)
    rets = np.diff(np.log(c))
    last = float(c[-1])
    s50, s200 = sma(c, 50), sma(c, 200)
    trend = "uptrend" if s50 and s200 and s50 > s200 and last > s50 else "downtrend" if s50 and s200 and s50 < s200 and last < s50 else "sideways"
    yr = c[-252:]
    peak = np.maximum.accumulate(yr)
    return {
        "last_close": round(last, 2), "sessions": len(c),
        "sma20": _r(sma(c, 20)), "sma50": _r(s50), "sma200": _r(s200), "trend": trend,
        "rsi14": _r(rsi(c)), "macd": _r(float(macd_line[-1])), "macd_signal": _r(float(signal[-1])),
        "macd_cross": "bullish" if macd_line[-1] > signal[-1] else "bearish",
        "atr14": _r(atr(h, l, c)), "volume_vs_20d": _r(float(v[-1] / v[-20:].mean())) if v[-20:].mean() else None,
        "return_1m_pct": _r(float((c[-1] / c[-22] - 1) * 100)) if len(c) > 22 else None,
        "return_1y_pct": _r(float((c[-1] / c[-253] - 1) * 100)) if len(c) > 253 else None,
        "volatility_annual_pct": _r(float(rets[-252:].std() * np.sqrt(252) * 100)),
        "max_drawdown_1y_pct": _r(float(((yr / peak) - 1).min() * 100)),
        "high_52w": _r(float(h[-252:].max())), "low_52w": _r(float(l[-252:].min())),
        "method": "numpy; adjusted daily closes; Wilder RSI/ATR; EMA(12,26,9) MACD",
    }


def _r(x: float | None, d: int = 2) -> float | None:
    return None if x is None else round(x, d)
