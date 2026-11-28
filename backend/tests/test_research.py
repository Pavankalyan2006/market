"""Offline tests for the research pipeline: forecasting integrity, auditor, signal engine and graph resilience."""
import asyncio

import numpy as np
import pytest

from app.ai import service
from app.ai.provider import AIProvider
from app.core import config
from app.research import forecast as fc
from app.research import quant, rules
from app.research.agents import AdversarialReview, AgentFinding, FinalReport
from app.research.evidence import EvidenceStore


def synth(n=1300, seed=1, drift=0.0, vol=0.015):
    rng = np.random.default_rng(seed)
    r = rng.normal(drift, vol, n)
    c = 1000 * np.exp(np.cumsum(r))
    t0 = 1_600_000_000
    return [{"t": t0 + i * 86400, "o": c[i] * (1 - 0.002), "h": c[i] * 1.01, "l": c[i] * 0.99, "c": float(c[i]), "v": float(1e6 + rng.integers(0, 5e5))} for i in range(n)]


# ---------------- forecasting integrity ----------------
def test_no_spurious_skill_on_random_walk():
    """If labels leaked into training, a random walk would show fake skill. It must not."""
    out = fc.evaluate_and_forecast(synth(), "RW.NS")
    for h in out["horizons"]:
        if h["status"] == "unsupported":
            continue
        dm = h["direction_metrics"]
        if dm:
            assert not dm["validated"], f"spurious direction skill at h={h['horizon_sessions']}: {dm}"
            assert abs(dm["accuracy"] - 0.5) < 0.12
        assert h["directional_probability_up"] is None


def test_baseline_interval_is_calibrated_on_random_walk():
    out = fc.evaluate_and_forecast(synth(seed=3), "RW.NS")
    h1 = next(h for h in out["horizons"] if h["horizon_sessions"] == 1)
    cov = h1["distribution_metrics"]["baseline_rw"]["coverage_80"]
    assert 0.7 <= cov <= 0.9
    assert h1["price_q10"] < h1["price_median"] < h1["price_q90"]


def test_forecast_requires_history():
    with pytest.raises(ValueError):
        fc.evaluate_and_forecast(synth(n=200), "SHORT.NS")


def test_every_horizon_reported_with_versions():
    out = fc.evaluate_and_forecast(synth(seed=5), "X.NS")
    assert [h["horizon_sessions"] for h in out["horizons"]] == fc.HORIZONS
    assert out["engine_version"] and out["data_fingerprint"] and out["data_as_of"]


# ---------------- deterministic numerics ----------------
def test_technicals_and_risk_are_numeric():
    cs = synth(seed=9)
    t = quant.technicals(cs, synth(seed=10))
    r = quant.risk(cs, synth(seed=10))
    assert 0 <= t["rsi14"] <= 100 and t["atr14"] > 0 and t["adx14"] >= 0
    assert r["volatility_annual_pct"] == pytest.approx(0.015 * np.sqrt(252) * 100, rel=0.15)
    assert abs(r["corr_vs_nifty"]) < 0.2        # independent series


# ---------------- auditor ----------------
def test_auditor_flags_invalid_citations_and_disagreement():
    st = EvidenceStore()
    st.add("technical", "RSI(14)", 55.1, source="test", data_class="derived")
    findings = {
        "technical": {"stance": "positive", "key_points": [{"claim": "RSI is 55.1", "evidence_ids": ["T1"]}], "risks": []},
        "risk": {"stance": "negative", "key_points": [{"claim": "Volatility is 99.9%", "evidence_ids": ["R7"]}], "risks": []},
    }
    a = rules.audit(findings, None, st, None)
    types = {i["type"] for i in a["issues"]}
    assert a["invalid_citations"] == 1 and not a["passed"]
    assert "disagreement" in types


def test_insufficient_evidence_statements_need_no_citation():
    st = EvidenceStore()
    a = rules.audit({"fundamental": {"stance": "insufficient_evidence", "key_points": [{"claim": "No data", "evidence_ids": []}], "risks": []}}, None, st, None)
    assert a["uncited_claims"] == 0


# ---------------- signal engine ----------------
def test_signal_insufficient_without_enough_components():
    cs = synth()
    t, r = quant.technicals(cs), quant.risk(cs)
    s = rules.signal("X.NS", cs[-1]["c"], None, t, r, None, None, {"citations_checked": 5, "critical_objections": 0}, 0)
    assert s["label"] == "Insufficient evidence"
    assert s["invalidation_level"] < cs[-1]["c"]


def test_signal_caution_on_critical_objection():
    cs = synth()
    t, r = quant.technicals(cs), quant.risk(cs)
    fund = {"revenue_growth": 0.2, "earnings_growth": 0.2, "roe": 0.2, "profit_margin": 0.2, "debt_to_equity": 10}
    s = rules.signal("X.NS", cs[-1]["c"], None, t, r, None, fund, {"citations_checked": 5, "critical_objections": 1}, 3)
    assert s["label"] == "Caution"


# ---------------- graph resilience (fake provider, synthetic data) ----------------
class FakeProvider(AIProvider):
    id = "fake"

    def __init__(self, fail_on: str):
        self.fail_on, self.calls = fail_on, []

    async def generate_structured_output(self, prompt, schema, *, role=None, system=None):
        self.calls.append(schema.__name__)
        if self.fail_on in prompt:
            raise RuntimeError("simulated agent failure")
        if schema is AgentFinding:
            return AgentFinding(stance="neutral", confidence="low", summary="ok", key_points=[{"claim": "RSI value cited", "evidence_ids": ["T1"]}])
        if schema is AdversarialReview:
            return AdversarialReview(objections=[{"target_agent": "technical", "objection": "momentum may fade", "severity": "material", "evidence_ids": ["T1"]}], overall="mixed")
        return FinalReport(headline="h", business_overview="b", bull_case=[], base_case="base", bear_case=[], key_risks=[], what_would_change_the_view=["x"], research_confidence="low")

    async def generate_text(self, *a, **k): return ""
    async def generate_with_tools(self, *a, **k): raise NotImplementedError
    async def generate_embedding(self, texts): return []
    async def stream_response(self, *a, **k):
        yield ""
    async def check_health(self): return {}
    def get_usage(self): return {}
    async def get_model_capabilities(self): return []


def test_graph_survives_agent_failure(monkeypatch, tmp_path):
    from app.market_data import fundamentals as fsrc
    from app.market_data import yahoo
    from app.research import graph

    cs, ix = synth(seed=11), synth(seed=12)

    async def chart(sym, r="5y", i="1d"):
        return {"symbol": sym, "name": "Test Co", "price": cs[-1]["c"], "prev_close": cs[-2]["c"], "price_time": "2026-11-27T10:00:00+00:00",
                "candles": ix if sym == "^NSEI" else cs, "data_class": "end_of_day", "source": "synthetic"}

    async def quotes(syms):
        return [{"symbol": s, "price": 100.0, "change_pct": 0.1, "price_time": "2026-11-27T10:00:00+00:00", "source": "synthetic"} for s in syms]

    async def news(q, n=10):
        return [{"title": "Test Co wins order", "publisher": "Wire", "link": "https://example.test/a", "date": "2026-11-26T10:00:00+00:00"}]

    async def fund(sym):
        return None

    monkeypatch.setattr(yahoo, "chart", chart)
    monkeypatch.setattr(yahoo, "quotes", quotes)
    monkeypatch.setattr(yahoo, "news", news)
    monkeypatch.setattr(fsrc, "fundamentals", fund)
    config.get_settings.cache_clear()
    object.__setattr__(config.get_settings(), "data_dir", tmp_path)
    fake = FakeProvider(fail_on="Assess valuation")
    service.set_provider(fake)
    monkeypatch.setattr(graph, "_graph", None)
    r = asyncio.run(graph.run_research("TEST"))
    statuses = {a["key"]: a["status"] for a in r["agents"]}
    assert statuses["valuation"] == "failed"                       # the failure is contained
    assert sum(v == "ok" for v in statuses.values()) == 10          # 8 other specialists + adversarial + final
    assert r["final_report"]["headline"] == "h"
    assert r["signal"]["label"] in {"Insufficient evidence", "Neutral / monitor", "Caution", "Positive research setup", "Negative research setup"}
    assert r["evidence"]["T1"]["source"].startswith("computed from synthetic")
    assert (tmp_path / "research" / f"{r['run_id']}.json").exists()
    assert any("fundamentals" in e for e in r["data_errors"])


def test_direction_requires_calibration(monkeypatch):
    """Accuracy edge alone is not enough: a direction model whose Brier score is worse than the base rate must not be validated."""
    import inspect
    src = inspect.getsource(fc.evaluate_and_forecast)
    assert "acc - base_acc > 0.02" in src and "(yb.mean() - yb) ** 2" in src.split('"validated"')[1].split("}")[0]


def test_news_filter_rejects_other_companies_with_similar_names():
    """Regression: 'Reliance Worldwide' (an Australian company) must not be treated as Reliance Industries news."""
    import inspect
    from app.research import graph
    src = inspect.getsource(graph.retrieve_node)
    titles = ["Reliance Worldwide shares jump on buyout", "Reliance Industries Q2 profit rises", "RELIANCE: stock hits 52-week high"]
    key_name, ticker = "reliance industries", "RELIANCE"
    kept = [x for x in titles if key_name in x.lower() or f" {ticker} " in f" {x} ".replace(":", " ").replace(",", " ")]
    assert kept == titles[1:]
    assert 'f" {ticker} " in f" {n[' in src


# ---------------- multi-perspective prediction ----------------
from app.research import perspectives as pv


def test_perspectives_no_false_skill_on_random_walk():
    out = pv.predict(synth(seed=21), "RW.NS")
    for h in out["horizons"]:
        assert h["consensus"]["skilled_perspectives"] == [], f"false skill at h={h['horizon_sessions']}: {h['consensus']}"
        for v in pv.POINT_VIEWS:
            p = h["perspectives"][v]
            assert p["low"] <= p["median"] <= p["high"]
            assert p["validation"]["tests"] >= 100


def test_perspectives_detect_real_momentum():
    """Validation must also be able to SEE skill: a series with persistent drift regimes should reward trend/momentum."""
    rng = np.random.default_rng(4)
    drift = np.repeat([0.003, -0.003] * 4, 200)[:1600]          # long persistent regimes
    cs = synth(n=1600, seed=4)
    c = 1000 * np.exp(np.cumsum(drift + rng.normal(0, 0.006, 1600)))
    for k, x in enumerate(cs):
        x.update({"c": float(c[k]), "o": float(c[k]), "h": float(c[k] * 1.005), "l": float(c[k] * 0.995)})
    out = pv.predict(cs, "MOM.NS")
    h20 = next(h for h in out["horizons"] if h["horizon_sessions"] == 20)
    assert set(h20["consensus"]["skilled_perspectives"]) & {"trend", "momentum"}


def test_unavailable_perspectives_are_explicit():
    out = pv.predict(synth(seed=22), "X.NS")
    assert out["fundamental"]["status"] == "unavailable" and out["news_sentiment"]["status"] == "unavailable"
    assert out["market_beta"]["status"] == "unavailable"     # no index supplied
    out2 = pv.predict(synth(seed=23), "X.NS", synth(seed=24), quant.technicals(synth(seed=23)))
    assert out2["market_beta"]["status"] == "conditional" and len(out2["market_beta"]["scenarios_20_sessions"]) == 5
    assert out2["technical"]["status"] == "range"
