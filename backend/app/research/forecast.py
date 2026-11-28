"""Numerical forecasting engine (no LLM). Gemini only explains these outputs.

Per horizon h ∈ {1,5,10,20,60,120,250} trading sessions:
  Distribution models (h-day log return quantiles q10/q50/q90):
    - baseline_rw:   zero-drift random walk with trailing 1y realised volatility (√h scaling)
    - ewma_vol:      RiskMetrics EWMA volatility (λ=0.94) + shrunk historical drift           [GARCH-like volatility clustering]
    - gbr_quantile:  sklearn GradientBoostingRegressor(loss='quantile') on technical features (h ≤ 20 only)
  Direction model (h ≤ 20): L2 logistic regression on the same features vs majority-class and momentum baselines.

Validation: expanding-window walk-forward with a purge gap of h sessions between training labels and the test window.
Metrics: interval coverage of [q10,q90] (target 80%), pinball loss, MAE of median vs realised return, directional
accuracy, precision/recall/F1, Brier score, calibration buckets. A model is "validated" for a horizon only if it beats
the random-walk baseline on pinball loss (distribution), or beats both direction baselines by >2pts with ≥100 tests AND
has a lower Brier score than the base rate (otherwise its scores are not calibrated probabilities and are not shown).
Otherwise the baseline is reported and the forecast is flagged "not validated" — never presented as reliable.
"""
from __future__ import annotations

import hashlib
import json
import warnings
from datetime import datetime, timezone

import numpy as np
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

warnings.filterwarnings("ignore")
HORIZONS = [1, 5, 10, 20, 60, 120, 250]
QS = (0.1, 0.5, 0.9)
ENGINE_VERSION = "forecast-engine-1.0.0"


def _features(c: np.ndarray, v: np.ndarray) -> np.ndarray:
    n = len(c)
    lr = np.diff(np.log(c), prepend=np.nan)
    f = np.full((n, 8), np.nan)
    for i in range(60, n):
        w20 = lr[i - 19:i + 1]
        f[i] = [
            np.log(c[i] / c[i - 1]), np.log(c[i] / c[i - 5]), np.log(c[i] / c[i - 20]), np.log(c[i] / c[i - 60]),
            np.nanstd(w20) * np.sqrt(252), np.nanstd(lr[i - 59:i + 1]) * np.sqrt(252),
            c[i] / c[i - 19:i + 1].mean() - 1, np.log(max(v[i], 1) / max(v[i - 19:i + 1].mean(), 1)),
        ]
    return f


def _pinball(y: np.ndarray, q: np.ndarray, tau: float) -> float:
    d = y - q
    return float(np.mean(np.maximum(tau * d, (tau - 1) * d)))


def _ewma_sigma(lr: np.ndarray, lam: float = 0.94) -> float:
    var = np.var(lr[:60])
    for x in lr[60:]:
        var = lam * var + (1 - lam) * x * x
    return float(np.sqrt(var))


def _dist_baseline(lr_hist: np.ndarray, h: int) -> tuple[float, float, float]:
    s = lr_hist[-252:].std(ddof=1) * np.sqrt(h)
    return (-1.2816 * s, 0.0, 1.2816 * s)


def _dist_ewma(lr_hist: np.ndarray, h: int) -> tuple[float, float, float]:
    s = _ewma_sigma(lr_hist[-500:]) * np.sqrt(h)
    mu = float(lr_hist[-750:].mean()) * h * 0.5  # shrink historical drift by half
    return (mu - 1.2816 * s, mu, mu + 1.2816 * s)


def evaluate_and_forecast(candles: list[dict], symbol: str) -> dict:
    c = np.array([x["c"] for x in candles], float)
    v = np.array([x["v"] for x in candles], float)
    t = [x["t"] for x in candles]
    n = len(c)
    if n < 300:
        raise ValueError("need at least 300 sessions of history for validated forecasts")
    lr = np.diff(np.log(c))
    X = _features(c, v)
    price = float(c[-1])
    data_as_of = datetime.fromtimestamp(t[-1], tz=timezone.utc).isoformat()
    results = []
    for h in HORIZONS:
        y = np.full(n, np.nan)
        y[:-h] = np.log(c[h:] / c[:-h])
        idx = np.array([i for i in range(60, n - h) if not np.isnan(X[i]).any()])
        independent = (n - 1) // h
        min_train = max(250, int(len(idx) * 0.5))
        if len(idx) < min_train + 30:
            results.append(_unsupported(h, price, "insufficient history for walk-forward validation"))
            continue
        # h ≤ 20: daily test points; longer horizons: every 5 sessions (overlapping windows; noted in limitations)
        test_points = idx[min_train::1 if h <= 20 else 5][:400]
        dist_preds: dict[str, list] = {"baseline_rw": [], "ewma_vol": [], "gbr_quantile": []}
        ys, dir_p, mom, maj = [], [], [], []
        fold_step = max(20, len(test_points) // 6)
        gbr_models: dict[float, GradientBoostingRegressor] | None = None
        logit = None
        scaler = None
        for k, i in enumerate(test_points):
            train = idx[(idx + h) < i]            # purge: training labels end before test point
            if len(train) < 200:
                continue
            ys.append(y[i])
            dist_preds["baseline_rw"].append(_dist_baseline(lr[:i], h))
            dist_preds["ewma_vol"].append(_dist_ewma(lr[:i], h))
            if h <= 20:
                if k % fold_step == 0 or gbr_models is None:   # refit periodically (expanding window)
                    tr = train[-1500:]
                    scaler = StandardScaler().fit(X[tr])
                    Xs = scaler.transform(X[tr])
                    gbr_models = {q: GradientBoostingRegressor(loss="quantile", alpha=q, n_estimators=60, max_depth=2, learning_rate=0.05,
                                                               subsample=0.8, random_state=7).fit(Xs, y[tr]) for q in QS}
                    lab = (y[tr] > 0).astype(int)
                    logit = LogisticRegression(C=0.5, max_iter=300).fit(Xs, lab) if 0 < lab.mean() < 1 else None
                    majority = int(lab.mean() >= 0.5)
                xi = scaler.transform(X[i:i + 1])
                qs = sorted(float(gbr_models[q].predict(xi)[0]) for q in QS)
                dist_preds["gbr_quantile"].append(tuple(qs))
                dir_p.append(float(logit.predict_proba(xi)[0, 1]) if logit else 0.5)
                mom.append(int(c[i] > c[i - 20]))
                maj.append(majority)
        Y = np.array(ys)
        if len(Y) < 30:
            results.append(_unsupported(h, price, "not enough out-of-sample test points"))
            continue
        metrics = {}
        for name, preds in dist_preds.items():
            if not preds:
                continue
            P = np.array(preds)
            metrics[name] = {
                "n_tests": len(P), "coverage_80": round(float(np.mean((Y >= P[:, 0]) & (Y <= P[:, 2]))), 3),
                "pinball": round(float(np.mean([_pinball(Y, P[:, j], q) for j, q in enumerate(QS)])), 6),
                "mae_median_return": round(float(np.mean(np.abs(Y - P[:, 1]))), 5),
            }
        best = min(metrics, key=lambda m: metrics[m]["pinball"])
        dist_validated = best != "baseline_rw" and metrics[best]["pinball"] < metrics["baseline_rw"]["pinball"] * 0.99 \
            and abs(metrics[best]["coverage_80"] - 0.8) <= 0.12
        direction = None
        if dir_p:
            D = np.array(dir_p)
            yb = (Y > 0).astype(int)
            pred = (D >= 0.5).astype(int)
            tp, fp, fn = int(((pred == 1) & (yb == 1)).sum()), int(((pred == 1) & (yb == 0)).sum()), int(((pred == 0) & (yb == 1)).sum())
            prec, rec = tp / (tp + fp or 1), tp / (tp + fn or 1)
            acc = float((pred == yb).mean())
            base_acc = max(float((np.array(maj) == yb).mean()), float((np.array(mom) == yb).mean()))
            buckets = []
            for lo, hi in [(0, .45), (.45, .55), (.55, 1.01)]:
                m = (D >= lo) & (D < hi)
                if m.sum():
                    buckets.append({"bucket": f"{int(lo*100)}-{int(min(hi,1)*100)}%", "n": int(m.sum()), "mean_pred": round(float(D[m].mean()), 3), "actual_up": round(float(yb[m].mean()), 3)})
            direction = {"accuracy": round(acc, 3), "baseline_accuracy": round(base_acc, 3), "precision": round(prec, 3), "recall": round(rec, 3),
                         "f1": round(2 * prec * rec / (prec + rec or 1), 3), "brier": round(float(np.mean((D - yb) ** 2)), 4),
                         "brier_baseline": round(float(np.mean((yb.mean() - yb) ** 2)), 4), "calibration": buckets,
                         # validated only if it beats baselines on accuracy AND is better calibrated than the base rate (Brier)
                         "validated": bool(acc - base_acc > 0.02 and len(Y) >= 100 and float(np.mean((D - yb) ** 2)) < float(np.mean((yb.mean() - yb) ** 2)))}
        # live forecast with the chosen model trained on all labelled data
        lab_idx = idx
        if best == "gbr_quantile" and h <= 20:
            sc = StandardScaler().fit(X[lab_idx[-1500:]])
            q_now = sorted(float(GradientBoostingRegressor(loss="quantile", alpha=q, n_estimators=60, max_depth=2, learning_rate=0.05, subsample=0.8,
                                                           random_state=7).fit(sc.transform(X[lab_idx[-1500:]]), y[lab_idx[-1500:]])
                                 .predict(sc.transform(X[-1:]))[0]) for q in QS)
        elif best == "ewma_vol":
            q_now = list(_dist_ewma(lr, h))
        else:
            q_now = list(_dist_baseline(lr, h))
        p_up = None
        if direction and direction["validated"]:
            sc = StandardScaler().fit(X[lab_idx[-1500:]])
            lab = (y[lab_idx[-1500:]] > 0).astype(int)
            p_up = round(float(LogisticRegression(C=0.5, max_iter=300).fit(sc.transform(X[lab_idx[-1500:]]), lab).predict_proba(sc.transform(X[-1:]))[0, 1]), 3)
        limitations = []
        if h >= 60:
            limitations.append(f"Only {independent} non-overlapping {h}-session periods in the data; validation used overlapping windows, "
                               "so effective sample size is far smaller than the test count. Treat as a wide scenario range.")
        if not dist_validated:
            limitations.append("No model beat the random-walk baseline out-of-sample; the range shown is the baseline volatility band.")
        if direction and not direction["validated"]:
            limitations.append("Direction model did not beat simple baselines; no directional probability is shown.")
        results.append({
            "horizon_sessions": h, "status": "validated" if dist_validated or (direction and direction["validated"]) else "baseline_only",
            "selected_model": best if dist_validated else "baseline_rw",
            "price_q10": round(price * float(np.exp(q_now[0])), 2), "price_median": round(price * float(np.exp(q_now[1])), 2), "price_q90": round(price * float(np.exp(q_now[2])), 2),
            "return_q10_pct": round(float(np.expm1(q_now[0])) * 100, 2), "return_median_pct": round(float(np.expm1(q_now[1])) * 100, 2), "return_q90_pct": round(float(np.expm1(q_now[2])) * 100, 2),
            "scenarios": {"bearish": round(price * float(np.exp(q_now[0])), 2), "base": round(price * float(np.exp(q_now[1])), 2), "bullish": round(price * float(np.exp(q_now[2])), 2)},
            "directional_probability_up": p_up, "distribution_metrics": metrics, "direction_metrics": direction,
            "training_period": [_iso(t[idx[0]]), _iso(t[idx[-1]])], "validation_points": int(len(Y)),
            "limitations": limitations,
        })
    fingerprint = hashlib.sha256(json.dumps([candles[0]["t"], candles[-1]["t"], len(candles), round(price, 4)]).encode()).hexdigest()[:12]
    return {"symbol": symbol, "engine_version": ENGINE_VERSION, "data_fingerprint": fingerprint, "current_price": round(price, 2),
            "data_as_of": data_as_of, "generated_at": datetime.now(timezone.utc).isoformat(), "horizons": results,
            "method": __doc__.strip().splitlines()[0]}


def _unsupported(h: int, price: float, why: str) -> dict:
    return {"horizon_sessions": h, "status": "unsupported", "reason": why, "current_price": price}


def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).date().isoformat()
