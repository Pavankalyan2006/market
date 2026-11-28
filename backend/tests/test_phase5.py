"""Phase 5 tests (synthetic fixtures only; never used for production claims)."""
import asyncio
from datetime import date, timedelta

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.core import config
from app.market import analytics, backtest as bt, models_registry as mr, store


@pytest.fixture(autouse=True)
def tmpdata(monkeypatch, tmp_path):
    monkeypatch.setenv("MARKETMIND_DEVICE_TOKEN", "t-123456789")
    config.get_settings.cache_clear()
    object.__setattr__(config.get_settings(), "data_dir", tmp_path)
    analytics._scan_cache.update(at=None, rows=None)
    yield
    config.get_settings.cache_clear()


def _bars(closes, opens=None, start=date(2021, 1, 4)):
    out, d = [], start
    for i, c in enumerate(closes):
        while d.weekday() >= 5:
            d += timedelta(days=1)
        o = opens[i] if opens is not None else c
        out.append({"t": 0, "date": d.isoformat(), "o": o, "h": max(o, c) * 1.002, "l": min(o, c) * 0.998, "c": c, "v": 1e6})
        d += timedelta(days=1)
    return out


def _load(symbol, bars):
    c = store._conn()
    c.executemany("INSERT OR REPLACE INTO prices VALUES (?,?,?,?,?,?,?,?,?)", [(symbol, b["date"], b["o"], b["h"], b["l"], b["c"], b["v"], "fixture", "now") for b in bars])
    c.commit()
    c.close()


# ---------------- costs & execution ----------------
def test_indian_delivery_costs():
    c = bt.Costs()
    v = 100_000.0
    buy, sell = c.charges(v, True), c.charges(v, False)
    brk = 20.0                                   # 0.03% of 1 lakh = 30 → capped at ₹20
    exch, sebi = v * 0.0000297, v * 10 / 1e7
    assert buy == pytest.approx(brk + exch + sebi + 100 + 15 + (brk + exch + sebi) * 0.18, rel=1e-9)   # STT 0.1%, stamp 0.015%
    assert sell == pytest.approx(buy - 15, rel=1e-9)


def test_no_lookahead_fills_at_next_open():
    """Price jumps at the close that triggers the signal; the fill must use the NEXT open, not that close."""
    closes = list(np.linspace(100, 90, 240)) + [130.0] + [131.0] * 40
    opens = [c for c in closes]
    opens[241] = 150.0                            # gap after the signal day
    _load("FIX.NS", _bars(closes, opens))
    _load("^NSEI", _bars(list(np.linspace(1000, 1100, len(closes)))))
    r = bt.run(bt.Params(strategy="breakout", symbol="FIX.NS", breakout_n=20, capital=100000, costs=bt.Costs(slippage_bps=0)))
    first = r["trade_log"][0]
    assert first["entry"] == pytest.approx(150.0)            # bought at next open, not at the 130 close


def test_drawdown_and_metrics_consistency():
    closes = [100.0] * 30 + [120.0] * 30 + [60.0] * 30 + [90.0] * 200
    _load("DD.NS", _bars(closes))
    _load("^NSEI", _bars([100.0] * len(closes)))
    r = bt.run(bt.Params(strategy="trend_following", symbol="DD.NS", fast=5, slow=10, costs=bt.Costs(slippage_bps=0, brokerage_pct=0, stt_pct=0, exchange_pct=0, sebi_per_crore=0, stamp_buy_pct=0)))
    m = r["metrics"]
    assert m["max_drawdown_pct"] <= 0 and m["benchmark_return_pct"] == 0
    assert set(r["metrics"]["yearly_returns_pct"]) and r["simulated"] is True
    assert any("Simulated" in x for x in r["limitations"])


def test_costs_reduce_returns():
    rng = np.random.default_rng(1)
    closes = list(100 * np.exp(np.cumsum(rng.normal(0, 0.02, 600))))
    _load("C.NS", _bars(closes))
    _load("^NSEI", _bars([100.0] * 600))
    free = bt.run(bt.Params(strategy="sma_cross", symbol="C.NS", fast=5, slow=20, costs=bt.Costs(0, 0, 0, 0, 0, 0, 0, 0)))
    costly = bt.run(bt.Params(strategy="sma_cross", symbol="C.NS", fast=5, slow=20, costs=bt.Costs(slippage_bps=50)))
    assert costly["metrics"]["total_return_pct"] < free["metrics"]["total_return_pct"]
    assert costly["total_costs_inr"] > 0 and free["total_costs_inr"] == 0


# ---------------- store ----------------
def test_store_upsert_is_idempotent_and_quality_flags():
    bars = _bars(list(np.linspace(100, 110, 300)))
    _load("^NSEI", bars)
    _load("Q.NS", [b for i, b in enumerate(bars) if i not in (100, 101, 102, 103, 104, 105, 106)])   # 7 missing days
    _load("Q.NS", bars[:10])                                                                       # re-load → no duplicates
    c = store._conn()
    c.execute("INSERT OR REPLACE INTO instruments VALUES ('Q.NS','Q','equity','IT','Large','NSE')")
    c.commit()
    n = c.execute("SELECT COUNT(*) FROM prices WHERE symbol='Q.NS'").fetchone()[0]
    c.close()
    assert n == 293                          # 300 - 7 missing; re-loading 10 existing days added no duplicates
    q = store.quality_report()
    row = next(r for r in q["rows"] if r["symbol"] == "Q.NS")
    assert row["missing_trading_days"] == 7 and not row["ok"]


# ---------------- regime ----------------
def test_regime_strong_bullish_on_broad_uptrend():
    n = 400
    nifty = np.linspace(100, 200, n)
    members = {f"S{i}": np.linspace(50, 80 + i, n) for i in range(20)}
    r = analytics.regime_at(nifty, members, np.full(n, 12.0), n - 1)
    assert r["label"] == "Strong bullish" and r["trend_score"] == 4 and r["breadth_above_50dma"] == 1.0


def test_regime_high_volatility_overrides():
    n = 400
    nifty = np.linspace(100, 200, n)
    r = analytics.regime_at(nifty, {"S": np.linspace(50, 60, n)}, np.full(n, 30.0), n - 1)
    assert r["label"] == "High volatility"


def test_regime_is_point_in_time():
    n = 400
    up_then_crash = np.concatenate([np.linspace(100, 200, 300), np.linspace(200, 100, 100)])
    members = {"S": up_then_crash}
    early = analytics.regime_at(up_then_crash, members, np.full(n, 12.0), 299)
    assert early["label"] == "Strong bullish"            # the later crash must not leak into the earlier classification


# ---------------- scanner logic ----------------
def test_scanner_reasons():
    base = {"breakout_55d": True, "volume_ratio_20d": 2.4, "breakdown_55d": False, "ma_cross": None, "rsi14": 62, "trend": {"medium": "up"},
            "macd_cross_recent": False, "macd_hist": 1, "rs_3m_vs_nifty_pct": 8, "rs_6m_vs_nifty_pct": 3, "sma200_cross": None, "pct_to_support": 5,
            "support": 90, "volatility_pct": 50, "adv_value_inr": 1e7, "max_drawdown_1y_pct": -40, "change_1d_pct": 3}
    assert "55-session high" in analytics._match("breakouts", base)
    assert "RSI 62" in analytics._match("rsi_momentum", base)
    assert analytics._match("relative_strength", base).startswith("Outperformed")
    risk = analytics._match("risk", base)
    assert "volatility 50" in risk and "₹5 cr" in risk and "drawdown" in risk
    assert analytics.scan("fundamental")["status"] == "unavailable"


# ---------------- forecast registry ----------------
def test_forecasts_resolve_against_actuals():
    closes = list(np.linspace(100, 150, 520))
    _load("^NSEI", _bars(closes))
    _load("F.NS", _bars(closes))
    h = store.history("F.NS")
    pred = {"symbol": "F.NS", "engine_version": "test", "data_as_of": h[400]["date"] + "T00:00:00", "current_price": h[400]["c"],
            "horizons": [{"horizon_sessions": 5, "perspectives": {"statistical": {"median": h[400]["c"], "low": h[400]["c"] * 0.9, "high": h[400]["c"] * 1.1}},
                          "consensus": {"median": h[400]["c"] * 1.01, "low": h[400]["c"] * 0.9, "high": h[400]["c"] * 1.1}}]}
    mr.log_prediction(pred, "replay")
    mr.log_prediction(pred, "replay")                    # duplicate ignored
    res = mr.resolve_due()
    assert res["resolved"] == 2
    rows = mr.history("F.NS")
    cons = next(r for r in rows if r["model"] == "consensus")
    assert cons["actual"] == pytest.approx(h[405]["c"]) and cons["direction_hit"] == 1 and cons["in_band"] == 1


# ---------------- API security ----------------
def test_phase5_routes_require_auth():
    from app.main import app
    cl = TestClient(app)
    for path in ("/v1/market/regime", "/v1/market/sectors", "/v1/scanner/breakouts", "/v1/models/health", "/v1/macro/overview", "/v1/market-data/freshness"):
        assert cl.get(path).status_code == 401
    assert cl.post("/v1/backtests", json={"strategy": "sma_cross"}).status_code == 401
    r = cl.post("/v1/backtests", json={"strategy": "rm -rf"}, headers={"Authorization": "Bearer t-123456789"})
    assert r.status_code == 422
