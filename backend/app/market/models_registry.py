"""Model registry, forecast history, forecast evaluation and model health.

Every forecast the API publishes is stored (model, version, horizon, data date, reference price, band). When the target
date's close exists in the price store, the forecast is resolved against the actual price. Health compares live error
with the model's own walk-forward error and with the random-walk benchmark, and flags degradation openly.

'replay' forecasts are produced point-in-time from history (each uses only data up to its own as-of date) so the track
record exists from day one; they are labelled source='replay' and never mixed up with live forecasts.
"""
from __future__ import annotations

import sqlite3
import threading
from datetime import datetime, timezone

import numpy as np

from ..core.config import get_settings
from ..research import perspectives as pv
from . import store

_lock = threading.Lock()
REGISTRY = [
    {"model_id": "statistical", "name": "Random walk + EWMA volatility", "version": pv.ENGINE_VERSION, "kind": "benchmark",
     "features": ["daily log returns"], "notes": "Benchmark that every other model must beat."},
    {"model_id": "trend", "name": "Trend extrapolation (60-session slope)", "version": pv.ENGINE_VERSION, "kind": "statistical", "features": ["log price"]},
    {"model_id": "mean_reversion", "name": "Mean reversion AR(1) to 50-DMA", "version": pv.ENGINE_VERSION, "kind": "statistical", "features": ["deviation from 50-DMA"]},
    {"model_id": "momentum", "name": "Momentum persistence (60-session)", "version": pv.ENGINE_VERSION, "kind": "statistical", "features": ["60-session return"]},
    {"model_id": "consensus", "name": "Skill-gated consensus", "version": pv.ENGINE_VERSION, "kind": "ensemble",
     "features": ["perspective medians"], "notes": "Weights only perspectives that pass the Diebold-Mariano skill gate; otherwise equals the benchmark."},
]
EVALUATED_NOT_DEPLOYED = {
    "gbr_quantile": "Gradient-boosted quantile regression (forecast-engine-1.0.0): did not beat the random walk on pinball loss for any tested stock.",
    "logistic_direction": "L2 logistic direction model: accuracy edge on some stocks but failed the Brier calibration gate.",
    "LightGBM / XGBoost / CatBoost / LSTM / GRU / TFT": "Not trained: ~1,240 daily rows per stock and no point-in-time fundamentals; would need panel data and stronger features to justify. Will be benchmarked against the same gate first.",
}


def _conn() -> sqlite3.Connection:
    c = sqlite3.connect(get_settings().data_dir / "market.db", check_same_thread=False)
    c.executescript("""
    CREATE TABLE IF NOT EXISTS forecasts(id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT, symbol TEXT, model TEXT, version TEXT, horizon INTEGER,
      created_at TEXT, as_of_date TEXT, ref_price REAL, median REAL, low REAL, high REAL, target_date TEXT, actual REAL, abs_err_pct REAL,
      in_band INTEGER, direction_hit INTEGER, UNIQUE(source, symbol, model, version, horizon, as_of_date));
    CREATE INDEX IF NOT EXISTS ix_fc_model ON forecasts(model, horizon);
    """)
    return c


def log_prediction(pred: dict, source: str = "live") -> int:
    as_of = pred["data_as_of"][:10]
    rows = []
    for h in pred["horizons"]:
        for m, v in [*h["perspectives"].items(), ("consensus", h["consensus"])]:
            rows.append((source, pred["symbol"], m, pred["engine_version"], h["horizon_sessions"], datetime.now(timezone.utc).isoformat(), as_of,
                         pred["current_price"], v["median"], v["low"], v["high"]))
    with _lock:
        c = _conn()
        c.executemany("INSERT OR IGNORE INTO forecasts(source,symbol,model,version,horizon,created_at,as_of_date,ref_price,median,low,high) VALUES (?,?,?,?,?,?,?,?,?,?,?)", rows)
        c.commit()
        n = c.total_changes
        c.close()
    return n


def resolve_due() -> dict:
    """Resolve forecasts whose target session now exists in the price store (trading-calendar aware via NIFTY dates)."""
    cal = [r["date"] for r in store.history("^NSEI")]
    pos = {d: i for i, d in enumerate(cal)}
    with _lock:
        c = _conn()
        open_rows = c.execute("SELECT id, symbol, horizon, as_of_date, ref_price, median, low, high FROM forecasts WHERE actual IS NULL").fetchall()
        c.close()
    closes: dict[str, dict] = {}
    updates = []
    for fid, sym, h, as_of, ref, med, lo, hi in open_rows:
        i = pos.get(as_of)
        if i is None or i + h >= len(cal):
            continue
        target = cal[i + h]
        if sym not in closes:
            closes[sym] = {r["date"]: r["c"] for r in store.history(sym)}
        act = closes[sym].get(target)
        if act is None:
            continue
        hit = None if abs(med / ref - 1) < 0.002 else int(np.sign(med - ref) == np.sign(act - ref))
        updates.append((target, act, abs(act / med - 1) * 100, int(lo <= act <= hi), hit, fid))
    with _lock:
        c = _conn()
        c.executemany("UPDATE forecasts SET target_date=?, actual=?, abs_err_pct=?, in_band=?, direction_hit=? WHERE id=?", updates)
        c.commit()
        c.close()
    return {"resolved": len(updates), "still_open": len(open_rows) - len(updates)}


def replay(symbols: list[str], months: int = 12, step_sessions: int = 21) -> dict:
    """Point-in-time historical forecasts: for each as-of date, the engine sees ONLY candles up to that date."""
    made = 0
    for sym in symbols:
        h = store.history(sym)
        if len(h) < 700:
            continue
        for k in range(len(h) - 1 - months * 21, len(h) - 1, step_sessions):
            pred = pv.predict(h[:k + 1], sym)
            made += log_prediction(pred, source="replay")
    res = resolve_due()
    return {"forecasts_logged": made, **res}


def health(source: str | None = None) -> dict:
    with _lock:
        c = _conn()
        q = "SELECT source, model, horizon, COUNT(*), AVG(abs_err_pct), AVG(in_band), AVG(direction_hit), COUNT(DISTINCT symbol), COUNT(direction_hit) FROM forecasts WHERE actual IS NOT NULL"
        args: tuple = ()
        if source:
            q += " AND source=?"
            args = (source,)
        rows = c.execute(q + " GROUP BY source, model, horizon", args).fetchall()
        opened = c.execute("SELECT COUNT(*) FROM forecasts WHERE actual IS NULL").fetchone()[0]
        c.close()
    stats: dict = {}
    for src, m, h, n, mae, cov, hit, nsym, ndir in rows:
        # direction accuracy is only reported once there are >= 30 directional calls (near-zero forecasts are not calls)
        stats.setdefault((src, h), {})[m] = {"n": n, "mae_pct": round(mae, 3), "coverage_80": round(cov, 3),
                                             "direction_hit": None if hit is None or ndir < 30 else round(hit, 3), "direction_calls": ndir, "symbols": nsym}
    out = []
    for (src, h), ms in sorted(stats.items()):
        base = ms.get("statistical")
        for m, s in ms.items():
            status = "ok"
            flags = []
            if s["n"] < 30:
                status, flags = "insufficient_data", [f"only {s['n']} resolved forecasts"]
            else:
                if s["coverage_80"] < 0.65:
                    flags.append(f"miscalibrated: only {round(s['coverage_80']*100)}% of outcomes inside the 80% band")
                if base and m != "statistical" and s["mae_pct"] > base["mae_pct"] * 1.05:
                    flags.append(f"worse than benchmark ({s['mae_pct']}% vs {base['mae_pct']}%)")
                status = "degraded" if flags else "ok"
            out.append({"source": src, "model": m, "horizon": h, **s, "benchmark_mae_pct": base["mae_pct"] if base else None, "status": status, "flags": flags,
                        "action": "suppress from consensus / review" if status == "degraded" else None})
    return {"rows": out, "open_forecasts": opened, "registry": REGISTRY, "evaluated_not_deployed": EVALUATED_NOT_DEPLOYED,
            "thresholds": {"min_resolved": 30, "min_coverage_80": 0.65, "max_mae_vs_benchmark": 1.05}}


def history(symbol: str, limit: int = 200) -> list[dict]:
    with _lock:
        c = _conn()
        rows = c.execute("SELECT source, model, horizon, as_of_date, ref_price, median, low, high, target_date, actual, abs_err_pct, in_band, direction_hit "
                         "FROM forecasts WHERE symbol=? ORDER BY as_of_date DESC, horizon LIMIT ?", (symbol, limit)).fetchall()
        c.close()
    keys = ("source", "model", "horizon", "as_of_date", "ref_price", "median", "low", "high", "target_date", "actual", "abs_err_pct", "in_band", "direction_hit")
    return [dict(zip(keys, r)) for r in rows]
