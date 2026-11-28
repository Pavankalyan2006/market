"""Research orchestrator (LangGraph StateGraph).

plan → retrieve (deterministic data + numerics) → 9 specialist agents in parallel → adversarial (fan-in)
     → audit + signal (deterministic) → final report.
"""
from __future__ import annotations

import asyncio
import json
import logging
import operator
import time
import uuid
from datetime import datetime, timezone
from typing import Annotated, Any, TypedDict

from langgraph.graph import END, START, StateGraph

from ..core.config import get_settings
from ..market_data import fundamentals as fundamentals_src
from ..market_data import yahoo
from . import forecast as fc
from . import quant, rules
from .agents import SPECS, AgentResult, run_adversarial, run_agent, run_final
from .evidence import EvidenceStore, now_iso

log = logging.getLogger("marketmind.research")
PIPELINE_VERSION = "research-pipeline-1.0.0"


def _merge(a: dict, b: dict) -> dict:
    return {**a, **b}


class ResearchState(TypedDict, total=False):
    run_id: str
    symbol: str
    started_at: str
    plan: list[str]
    store: EvidenceStore
    data: dict
    findings: Annotated[dict, _merge]
    agent_runs: Annotated[list, operator.add]
    trace: Annotated[list, operator.add]
    adversarial: dict | None
    audit: dict
    signal: dict
    final: dict | None


def _trace(step: str, t0: float, **extra: Any) -> list[dict]:
    return [{"step": step, "seconds": round(time.time() - t0, 2), "at": now_iso(), **extra}]


async def plan_node(s: ResearchState) -> dict:
    t0 = time.time()
    return {"plan": ["retrieve", *SPECS.keys(), "adversarial", "audit", "signal", "final"], "trace": _trace("plan", t0)}


async def retrieve_node(s: ResearchState) -> dict:
    t0 = time.time()
    sym = yahoo.normalize_symbol(s["symbol"])
    st = EvidenceStore()
    results = await asyncio.gather(yahoo.chart(sym, "5y", "1d"), yahoo.chart("^NSEI", "5y", "1d"),
                                   yahoo.quotes(["^NSEI", "^NSEBANK", "^INDIAVIX"]), yahoo.news(sym.split(".")[0], 10),
                                   fundamentals_src.fundamentals(sym), return_exceptions=True)
    ch, ix, mkt, news, fund = results
    errors = [f"{n}: {type(r).__name__}: {str(r)[:120]}" for n, r in zip(("chart", "index", "market", "news", "fundamentals"), results) if isinstance(r, Exception)]
    if isinstance(ch, Exception):
        raise RuntimeError(f"No price history for {sym}: {ch}")
    ixc = None if isinstance(ix, Exception) else ix["candles"]
    src = ch["source"]
    price, ptime = float(ch["price"]), ch["price_time"]
    st.add("price", "Last price (INR)", round(price, 2), source=src, as_of=ptime, data_class="delayed")
    if len(ch["candles"]) >= 2:
        prev = ch["candles"][-2]["c"]
        st.add("price", "Change vs previous session close (%)", round((ch["candles"][-1]["c"] / prev - 1) * 100, 2), source=src, as_of=ptime, data_class="delayed")
    tech = quant.technicals(ch["candles"], ixc)
    last_bar = datetime.fromtimestamp(ch["candles"][-1]["t"], tz=timezone.utc).isoformat()
    for k, v in [("RSI(14)", tech["rsi14"]), ("MACD / signal / histogram", f'{tech["macd"]} / {tech["macd_signal"]} / {tech["macd_hist"]}'),
                 ("ADX(14), +DI, -DI", f'{tech["adx14"]}, {tech["plus_di"]}, {tech["minus_di"]}'), ("ATR(14) and ATR % of price", f'{tech["atr14"]} ({tech["atr_pct"]}%)'),
                 ("SMA 20/50/200", tech["sma"]), ("EMA 9/21/50", tech["ema"]), ("Bollinger bands (20, 2σ) and %B", tech["bollinger"]),
                 ("20-day VWAP", tech["vwap_20d"]), ("Volume vs 20-day average (x)", tech["volume_ratio_20d"]), ("Trend short/medium/long", tech["trend"]),
                 ("55-session breakout / breakdown", f'breakout={tech["breakout_55d"]}, breakdown={tech["breakdown_55d"]} (55d high {tech["high_55d"]}, low {tech["low_55d"]})'),
                 ("Support levels (level, touches)", tech["supports"]), ("Resistance levels (level, touches)", tech["resistances"]),
                 ("Relative strength vs NIFTY 50 (pct points)", tech["relative_strength"])]:
        st.add("technical", k, v, source=f"computed from {src} adjusted daily OHLCV", as_of=last_bar, data_class="derived", note=tech["method"][:120])
    rk = quant.risk(ch["candles"], ixc)
    for k in ("volatility_annual_pct", "max_drawdown_1y_pct", "var95_1d_pct", "cvar95_1d_pct", "beta_vs_nifty", "corr_vs_nifty", "gap_risk_p95_pct", "avg_daily_traded_value_inr", "liquidity", "level"):
        st.add("risk", k.replace("_", " "), rk[k], source="computed (numpy)", as_of=last_bar, data_class="derived")
    c = [x["c"] for x in ch["candles"]]
    for lbl, n in (("1-month return %", 21), ("3-month return %", 63), ("1-year return %", 252)):
        if len(c) > n:
            st.add("quant", lbl, round((c[-1] / c[-n - 1] - 1) * 100, 2), source="computed (numpy)", as_of=last_bar, data_class="derived")
    forecast = None
    try:
        forecast = await asyncio.to_thread(fc.evaluate_and_forecast, ch["candles"], sym)
        for h in forecast["horizons"]:
            if h["status"] == "unsupported":
                st.add("forecast", f'{h["horizon_sessions"]}-session forecast', f'unsupported: {h["reason"]}', source=fc.ENGINE_VERSION, data_class="model_output")
                continue
            dm = h["direction_metrics"]
            st.add("forecast", f'{h["horizon_sessions"]}-session forecast ({h["status"]}, model {h["selected_model"]})',
                   {"q10": h["price_q10"], "median": h["price_median"], "q90": h["price_q90"], "p_up": h["directional_probability_up"],
                    "coverage80": h["distribution_metrics"].get(h["selected_model"], {}).get("coverage_80"),
                    "direction_acc_vs_baseline": [dm["accuracy"], dm["baseline_accuracy"]] if dm else None},
                   source=f'{fc.ENGINE_VERSION} walk-forward ({h["validation_points"]} tests)', as_of=forecast["data_as_of"], data_class="model_output",
                   note="; ".join(h["limitations"])[:200] or None)
    except Exception as e:
        errors.append(f"forecast: {e}")
    f = None if isinstance(fund, Exception) else fund
    if f:
        for k in ("sector", "industry", "market_cap", "revenue_growth", "earnings_growth", "gross_margin", "operating_margin", "profit_margin", "roe", "roa",
                  "debt_to_equity", "current_ratio", "free_cashflow", "operating_cashflow", "total_revenue", "ebitda", "eps_ttm", "dividend_yield",
                  "insiders_pct", "institutions_pct"):
            if f.get(k) is not None:
                st.add("fundamental", k.replace("_", " "), f[k], source=f["source"], as_of=now_iso()[:10], data_class="periodic_filing")
        if f.get("summary"):
            st.add("fundamental", "business description", f["summary"][:700], source=f["source"], data_class="periodic_filing")
        for lbl, key in (("annual results (revenue, net income)", "annual"), ("quarterly results", "quarterly"), ("cash flow (operating CF, capex)", "cashflow")):
            if f.get(key):
                st.add("fundamental", lbl, f[key][:5], source=f["source"], data_class="periodic_filing")
        if f.get("next_earnings_ts"):
            st.add("event", "Next results date (provider calendar; may be an estimate)", datetime.fromtimestamp(f["next_earnings_ts"], tz=timezone.utc).date().isoformat(),
                   source=f["source"], data_class="periodic_filing", note="date confidence: medium (provider estimate, verify on exchange filings)")
    val = rules.valuation(f, price)
    if val.get("available"):
        for k, v in val.items():
            if k != "available":
                st.add("valuation", k.replace("_", " "), v, source="computed from provider fundamentals", data_class="derived")
    nitems = [] if isinstance(news, Exception) else list(news)
    # also search by company name (ticker-only search often returns generic market stories)
    first = (ch.get("name") or "").split(" ")[0]
    if first and len(first) > 2:
        try:
            extra = await yahoo.news(" ".join((ch.get("name") or first).split()[:2]), 10)
            seen = {n["link"] for n in nitems}
            nitems += [n for n in extra if n["link"] not in seen]
        except Exception as e:
            errors.append(f"news (company name): {type(e).__name__}")
    # keep only headlines that clearly name THIS company (two-word name or ticker); never pad with other companies' news
    words = (ch.get("name") or "").split()
    key_name = " ".join(words[:2]).lower() if len(words) >= 2 else first.lower()
    ticker = sym.split(".")[0]           # exact upper-case symbol only: "RELIANCE", not the word "Reliance"
    nitems = [n for n in nitems if key_name in (n["title"] or "").lower() or f" {ticker} " in f" {n['title'] or ''} ".replace(":", " ").replace(",", " ")]
    for n in nitems:
        st.add("news", n["title"], {"publisher": n["publisher"], "date": n["date"]}, source=n["publisher"] or "news", as_of=n["date"], url=n["link"], data_class="news_publication")
    if not isinstance(mkt, Exception):
        for q in mkt:
            st.add("market", f'{q["symbol"]} level and day change %', [q["price"], q["change_pct"]], source=q["source"], as_of=q["price_time"], data_class="delayed")
    if ixc:
        ic = [x["c"] for x in ixc]
        st.add("market", "NIFTY 50 vs its 50/200-day averages", {"close": round(ic[-1], 1), "sma50": round(sum(ic[-50:]) / 50, 1), "sma200": round(sum(ic[-200:]) / 200, 1)},
               source="computed from NIFTY 50 daily data", data_class="derived")
    if not f:
        errors.append("fundamentals: unavailable from current data source (provider blocks unauthenticated clients); fundamental and valuation agents will report insufficient evidence")
    data = {"symbol": sym, "name": ch["name"], "price": price, "price_time": ptime, "tech": tech, "risk": rk, "forecast": forecast,
            "fundamentals_available": bool(f), "valuation": val, "news_count": len(nitems), "errors": errors, "fund": f}
    return {"store": st, "data": data, "trace": _trace("retrieve", t0, evidence_items=len(st.items), errors=errors)}


def _agent_node(key: str):
    async def node(s: ResearchState) -> dict:
        r: AgentResult = await run_agent(SPECS[key], s["data"]["symbol"], s["store"])
        return {"findings": {key: r.finding} if r.finding else {}, "agent_runs": [r.__dict__],
                "trace": [{"step": f"agent:{key}", "status": r.status, "seconds": r.seconds, "at": now_iso(), "error": r.error}]}
    return node


async def adversarial_node(s: ResearchState) -> dict:
    r = await run_adversarial(s["data"]["symbol"], s.get("findings", {}), s["store"])
    return {"adversarial": r.finding, "agent_runs": [r.__dict__], "trace": [{"step": "agent:adversarial", "status": r.status, "seconds": r.seconds, "at": now_iso(), "error": r.error}]}


async def audit_signal_node(s: ResearchState) -> dict:
    t0 = time.time()
    d = s["data"]
    au = rules.audit(s.get("findings", {}), s.get("adversarial"), s["store"], d["price_time"])
    sig = rules.signal(d["symbol"], d["price"], d["price_time"], d["tech"], d["risk"], d["forecast"], d["fund"], au, d["news_count"])
    return {"audit": au, "signal": sig, "trace": _trace("audit+signal", t0, label=sig["label"], audit_passed=au["passed"])}


async def final_node(s: ResearchState) -> dict:
    r = await run_final(s["data"]["symbol"], s.get("findings", {}), s.get("adversarial"), s["audit"], s["signal"], s["store"])
    return {"final": r.finding, "agent_runs": [r.__dict__], "trace": [{"step": "agent:final", "status": r.status, "seconds": r.seconds, "at": now_iso(), "error": r.error}]}


def build_graph():
    g = StateGraph(ResearchState)
    g.add_node("plan", plan_node)
    g.add_node("retrieve", retrieve_node)
    for key in SPECS:
        g.add_node(f"agent_{key}", _agent_node(key))
    g.add_node("adversarial", adversarial_node)
    g.add_node("audit_signal", audit_signal_node)
    g.add_node("final", final_node)
    g.add_edge(START, "plan")
    g.add_edge("plan", "retrieve")
    for key in SPECS:
        g.add_edge("retrieve", f"agent_{key}")
        g.add_edge(f"agent_{key}", "adversarial")
    g.add_edge("adversarial", "audit_signal")
    g.add_edge("audit_signal", "final")
    g.add_edge("final", END)
    return g.compile()


_graph = None


async def run_research(symbol: str) -> dict:
    global _graph
    _graph = _graph or build_graph()
    run_id = f"rr_{datetime.now(timezone.utc):%Y%m%d%H%M%S}_{uuid.uuid4().hex[:6]}"
    t0 = time.time()
    s = await _graph.ainvoke({"run_id": run_id, "symbol": symbol, "started_at": now_iso(), "findings": {}, "agent_runs": [], "trace": []})
    d = s["data"]
    report = {
        "run_id": run_id, "pipeline_version": PIPELINE_VERSION, "symbol": d["symbol"], "name": d["name"], "generated_at": now_iso(),
        "duration_seconds": round(time.time() - t0, 1), "latest_price": d["price"], "price_time": d["price_time"],
        "signal": s["signal"], "final_report": s.get("final"), "agent_findings": s.get("findings", {}), "adversarial_review": s.get("adversarial"),
        "audit": s["audit"], "agents": s.get("agent_runs", []), "trace": s.get("trace", []),
        "technicals": d["tech"], "risk": d["risk"], "forecast": d["forecast"], "valuation": d["valuation"],
        "evidence": {k: v.model_dump() for k, v in s["store"].items.items()}, "data_errors": d["errors"],
        "versions": {"pipeline": PIPELINE_VERSION, "forecast_engine": fc.ENGINE_VERSION, "data_fingerprint": (d["forecast"] or {}).get("data_fingerprint")},
        "disclaimer": "Research and decision-support only. Not investment advice. Prices delayed; forecasts are probabilistic.",
    }
    out = get_settings().data_dir / "research"
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{run_id}.json").write_text(json.dumps(report, default=str), encoding="utf-8")
    log.info("research %s %s done in %.1fs: %s", run_id, d["symbol"], report["duration_seconds"], s["signal"]["label"])
    return report
