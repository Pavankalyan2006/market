"""Multi-perspective price prediction for Indian stocks (deterministic; no LLM numbers).

Each perspective is an independent predictor of the h-session log return. Every one is evaluated with the SAME
walk-forward protocol (expanding window, purge gap = h, parameters fitted only on data before each test point):

  statistical     zero-drift random walk with EWMA volatility (the 'no change' benchmark every other view must beat)
  trend           slope of a 60-session log-price regression, continued h sessions from today's price
  mean_reversion  AR(1) pull of price back toward its 50-session average (φ fitted on past deviations)
  momentum        past-60-session return persistence; slope k fitted by regression on past (h-ahead) outcomes
  market_beta     stock move implied by NIFTY 50 scenarios (conditional what-if, not a forecast; excluded from consensus)
  technical       ATR channel + nearest support/resistance zones (range view; median = current price)
  fundamental     needs licensed fundamentals → reported 'unavailable' when the data source can't supply them
  news_sentiment  needs a reliable Indian news feed → reported 'unavailable' when absent

Prediction intervals for every point perspective = its median + the 10th/90th percentile of its OWN past errors, so the
band width reflects how wrong that perspective has actually been. Consensus = inverse-MAE weighted median of the
perspectives whose out-of-sample MAE beats the random walk by >1% AND passes a one-sided Diebold-Mariano test (p<0.05,
Newey-West variance with lag h-1 to account for overlapping windows) with at least 30 non-overlapping test periods;
if none did, consensus is 'no change' and says so.
"""
from __future__ import annotations

from datetime import datetime, timezone

import numpy as np

ENGINE_VERSION = "perspectives-1.0.0"
HORIZONS = [1, 5, 20, 60]
POINT_VIEWS = ["statistical", "trend", "mean_reversion", "momentum"]
LABELS = {
    "statistical": "Statistical (random walk + EWMA volatility)", "trend": "Trend extrapolation", "mean_reversion": "Mean reversion",
    "momentum": "Momentum persistence", "market_beta": "Market / beta (NIFTY scenarios)", "technical": "Technical levels",
    "fundamental": "Fundamental / valuation", "news_sentiment": "News & sentiment",
}


# ---------------- point predictors: f(log_prices up to i, i, h, fit) -> predicted h-session log return ----------------
def _trend(lp: np.ndarray, i: int, h: int, _fit) -> float:
    y = lp[i - 59:i + 1]
    x = np.arange(60)
    b, _a = np.polyfit(x, y, 1)
    return float(b * h)          # continue the fitted 60-session slope from today's price


def _mr_phi(lp: np.ndarray, i: int) -> float:
    c = np.exp(lp[max(0, i - 560):i + 1])
    sma = np.convolve(c, np.ones(50) / 50, mode="valid")
    d = np.log(c[49:] / sma)
    if len(d) < 60:
        return 0.97
    phi = float(np.dot(d[1:], d[:-1]) / (np.dot(d[:-1], d[:-1]) or 1))
    return min(0.999, max(0.0, phi))


def _mean_reversion(lp: np.ndarray, i: int, h: int, fit) -> float:
    c = np.exp(lp[i - 49:i + 1])
    d = float(np.log(c[-1] / c.mean()))
    phi = fit if fit is not None else _mr_phi(lp, i)
    return float(d * (phi ** h) - d)


def _momentum_fit(lp: np.ndarray, i: int, h: int) -> float:
    js = np.arange(61, i - h, 3)
    if len(js) < 50:
        return 0.0
    x = lp[js] - lp[js - 60]
    y = lp[js + h] - lp[js]
    k = float(np.dot(x, y) / (np.dot(x, x) or 1))
    return float(np.clip(k, -0.5, 0.5))


def _momentum(lp: np.ndarray, i: int, h: int, fit) -> float:
    return float((fit if fit is not None else 0.0) * (lp[i] - lp[i - 60]))


def _statistical(lp: np.ndarray, i: int, h: int, _fit) -> float:
    return 0.0


PREDICTORS = {"statistical": _statistical, "trend": _trend, "mean_reversion": _mean_reversion, "momentum": _momentum}


def _fit(view: str, lp: np.ndarray, i: int, h: int):
    if view == "mean_reversion":
        return _mr_phi(lp, i)
    if view == "momentum":
        return _momentum_fit(lp, i, h)
    return None


def _ewma_sigma(r: np.ndarray, lam: float = 0.94) -> float:
    var = float(np.var(r[:60])) if len(r) >= 60 else float(np.var(r))
    for x in r[60:]:
        var = lam * var + (1 - lam) * x * x
    return float(np.sqrt(var))


def _walk_forward(lp: np.ndarray, h: int, view: str, max_tests: int = 250) -> dict:
    n = len(lp)
    start = max(300, n // 2)
    pts = np.arange(start, n - h, max(1, (n - h - start) // max_tests))
    preds, actual, refit_every, fit = [], [], 20, None
    for k, i in enumerate(pts):
        if view in ("momentum", "mean_reversion") and (fit is None or k % refit_every == 0):
            fit = _fit(view, lp, int(i - h), h)   # purge: parameters use only outcomes that ended before i
        preds.append(PREDICTORS[view](lp, int(i), h, fit))
        actual.append(lp[i + h] - lp[i])
    p, a = np.array(preds), np.array(actual)
    err = a - p
    nonzero = np.abs(p) > 1e-6
    return {"abs_err": np.abs(err), "n": int(len(p)), "mae": float(np.mean(np.abs(err))), "err_q10": float(np.quantile(err, 0.1)), "err_q90": float(np.quantile(err, 0.9)),
            "direction_hit": float(np.mean(np.sign(p[nonzero]) == np.sign(a[nonzero]))) if nonzero.sum() >= 30 else None,
            "coverage_80": float(np.mean((err >= np.quantile(err, 0.1)) & (err <= np.quantile(err, 0.9))))}


def _dm_pvalue(loss_model: np.ndarray, loss_base: np.ndarray, h: int, step: int) -> float:
    """One-sided Diebold-Mariano test (model better than baseline) with Newey-West variance for overlapping horizons."""
    from math import erf, sqrt
    d = loss_model - loss_base
    n = len(d)
    if n < 30:
        return 1.0
    lag = min(max(0, int(np.ceil(h / max(step, 1))) - 1), n // 4)
    dc = d - d.mean()
    var = float(np.dot(dc, dc) / n)
    for k in range(1, lag + 1):
        var += 2 * (1 - k / (lag + 1)) * float(np.dot(dc[k:], dc[:-k]) / n)
    if var <= 0:
        return 1.0
    z = d.mean() / sqrt(var / n)
    return float(0.5 * (1 + erf(z / sqrt(2))))     # P(Z <= z); small when the model's loss is clearly lower


def predict(candles: list[dict], symbol: str, index_candles: list[dict] | None = None, technicals: dict | None = None,
            fundamentals: dict | None = None, news_count: int = 0) -> dict:
    c = np.array([x["c"] for x in candles], float)
    if len(c) < 400:
        raise ValueError("need at least 400 sessions of history for multi-perspective validation")
    lp = np.log(c)
    i = len(c) - 1
    price = float(c[-1])
    r = np.diff(lp)
    sig = _ewma_sigma(r[-500:])
    horizons = []
    for h in HORIZONS:
        views: dict[str, dict] = {}
        rw = _walk_forward(lp, h, "statistical")
        for v in POINT_VIEWS:
            wf = rw if v == "statistical" else _walk_forward(lp, h, v)
            fit = _fit(v, lp, i - h, h) if v in ("momentum", "mean_reversion") else None
            mu = PREDICTORS[v](lp, i, h, fit)
            if v == "statistical":
                lo, hi = -1.2816 * sig * np.sqrt(h), 1.2816 * sig * np.sqrt(h)
            else:
                lo, hi = mu + wf["err_q10"], mu + wf["err_q90"]
            skill = (rw["mae"] - wf["mae"]) / rw["mae"] if v != "statistical" else 0.0
            step = max(1, (len(lp) - h - max(300, len(lp) // 2)) // 250)
            pval = _dm_pvalue(wf["abs_err"], rw["abs_err"], h, step) if v != "statistical" else 1.0
            views[v] = {
                "label": LABELS[v], "status": "available", "median": round(price * float(np.exp(mu)), 2),
                "low": round(price * float(np.exp(min(lo, mu))), 2), "high": round(price * float(np.exp(max(hi, mu))), 2),
                "expected_return_pct": round(float(np.expm1(mu)) * 100, 2), "direction": "up" if mu > 0.002 else "down" if mu < -0.002 else "flat",
                "validation": {"tests": wf["n"], "mae_pct": round(wf["mae"] * 100, 3), "random_walk_mae_pct": round(rw["mae"] * 100, 3),
                               "skill_vs_random_walk_pct": round(skill * 100, 2), "direction_hit_rate": None if wf["direction_hit"] is None else round(wf["direction_hit"], 3),
                               "dm_p_value": None if v == "statistical" else round(pval, 4),
                               "independent_periods": int((len(lp) - max(300, len(lp) // 2)) // h)},
                "beats_baseline": bool(v != "statistical" and skill > 0.01 and pval < 0.05 and (len(lp) - max(300, len(lp) // 2)) // h >= 30),
                "parameters": {"fitted": None if fit is None else round(float(fit), 4)},
            }
        # consensus: inverse-MAE weights over perspectives with out-of-sample skill
        skilled = [v for v in POINT_VIEWS if views[v]["beats_baseline"]]
        if skilled:
            w = np.array([1 / views[v]["validation"]["mae_pct"] for v in skilled])
            med = float(np.dot(w, [np.log(views[v]["median"] / price) for v in skilled]) / w.sum())
            basis = f"inverse-MAE weighted: {', '.join(skilled)}"
        else:
            med, basis = 0.0, "no perspective beat 'no change' out-of-sample → consensus is no change"
        band = (views["statistical"]["low"], views["statistical"]["high"])
        ups = [v for v in POINT_VIEWS[1:] if views[v]["direction"] == "up"]
        downs = [v for v in POINT_VIEWS[1:] if views[v]["direction"] == "down"]
        horizons.append({
            "horizon_sessions": h, "perspectives": views,
            "consensus": {"median": round(price * float(np.exp(med)), 2), "low": band[0], "high": band[1], "expected_return_pct": round(float(np.expm1(med)) * 100, 2),
                          "basis": basis, "skilled_perspectives": skilled},
            "agreement": {"up": ups, "down": downs, "flat": [v for v in POINT_VIEWS[1:] if v not in ups and v not in downs],
                          "disagreement": bool(ups and downs)},
        })
    # conditional & range perspectives
    market = {"label": LABELS["market_beta"], "status": "unavailable", "reason": "no NIFTY history"}
    if index_candles and len(index_candles) > 260:
        ix = {int(x["t"] // 86400): x["c"] for x in index_candles}
        pairs = [(x["c"], ix[int(x["t"] // 86400)]) for x in candles[-260:] if int(x["t"] // 86400) in ix]
        if len(pairs) > 120:
            s_, m_ = np.diff(np.log([p[0] for p in pairs])), np.diff(np.log([p[1] for p in pairs]))
            beta = float(np.cov(s_, m_)[0, 1] / m_.var(ddof=1))
            idio = float(np.std(s_ - beta * m_, ddof=1))
            market = {"label": LABELS["market_beta"], "status": "conditional", "beta_1y": round(beta, 2), "idiosyncratic_vol_daily_pct": round(idio * 100, 2),
                      "scenarios_20_sessions": [{"nifty_move_pct": m, "stock_expected_pct": round(beta * m, 2),
                                                 "stock_range_pct": [round(beta * m - 1.2816 * idio * np.sqrt(20) * 100, 2), round(beta * m + 1.2816 * idio * np.sqrt(20) * 100, 2)]}
                                                for m in (-10, -5, 0, 5, 10)],
                      "note": "What-if: depends on where NIFTY goes, which this does not forecast. Excluded from consensus."}
    tech = {"label": LABELS["technical"], "status": "unavailable", "reason": "technicals not supplied"}
    if technicals:
        atr = technicals.get("atr14") or price * 0.02
        tech = {"label": LABELS["technical"], "status": "range", "atr14": atr,
                "atr_channel_20_sessions": [round(price - 1.2816 * atr * np.sqrt(20) / 1.25, 2), round(price + 1.2816 * atr * np.sqrt(20) / 1.25, 2)],
                "supports": technicals.get("supports", [])[:2], "resistances": technicals.get("resistances", [])[:2],
                "trend": technicals.get("trend"), "note": "Zones where price has repeatedly reversed; not a point forecast."}
    fund = {"label": LABELS["fundamental"], "status": "unavailable",
            "reason": "No licensed fundamentals source connected; valuation-based targets would be guesses."}
    if fundamentals and fundamentals.get("target_mean"):
        fund = {"label": LABELS["fundamental"], "status": "third_party", "analyst_target_mean": fundamentals["target_mean"],
                "analyst_count": fundamentals.get("analyst_count"), "implied_return_pct": round((fundamentals["target_mean"] / price - 1) * 100, 2),
                "note": "Third-party analyst consensus (12-month), not a MarketMind model."}
    news = {"label": LABELS["news_sentiment"], "status": "unavailable" if news_count == 0 else "qualitative",
            "reason": "No company-specific Indian news from the current source." if news_count == 0 else f"{news_count} headlines; see Agent research for interpretation (not converted to a price)."}
    return {"symbol": symbol, "engine_version": ENGINE_VERSION, "current_price": round(price, 2),
            "data_as_of": datetime.fromtimestamp(candles[-1]["t"], tz=timezone.utc).isoformat(), "generated_at": datetime.now(timezone.utc).isoformat(),
            "horizons": horizons, "market_beta": market, "technical": tech, "fundamental": fund, "news_sentiment": news,
            "method": __doc__.strip().split("\n\n")[0]}
