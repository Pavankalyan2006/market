"""Deterministic parts of the pipeline: valuation maths, research auditor, and the research signal engine.

The signal is computed from numbers and validated evidence only — LLM stances are displayed, never scored.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

from .evidence import EvidenceStore


# ---------------- valuation ----------------
def valuation(f: dict | None, price: float) -> dict:
    if not f:
        return {"available": False, "reason": "No verified fundamentals from the current data source."}
    out: dict = {"available": True, "multiples": {k: f.get(k) for k in ("pe", "forward_pe", "pb", "ev_to_ebitda", "ps") if f.get(k) is not None}}
    if f.get("pe") and f["pe"] > 0:
        out["earnings_yield_pct"] = round(100 / f["pe"], 2)
    g = f.get("earnings_growth") if f.get("earnings_growth") is not None else f.get("revenue_growth")
    if f.get("pe") and g and g > 0:
        out["peg"] = round(f["pe"] / (g * 100), 2)
    if f.get("target_mean"):
        out["analyst_target_gap_pct"] = round((f["target_mean"] / price - 1) * 100, 1)
        out["analyst_count"] = f.get("analyst_count")
    fcf, mcap = f.get("free_cashflow"), f.get("market_cap")
    if fcf and fcf > 0 and mcap and g is not None:
        growth = max(0.0, min(0.15, g))
        def dcf(disc: float, term: float = 0.05) -> float:
            cf, pv = fcf, 0.0
            for yr in range(1, 6):
                cf *= 1 + growth
                pv += cf / (1 + disc) ** yr
            tv = cf * (1 + term) / (disc - term)
            return pv + tv / (1 + disc) ** 5
        base = dcf(0.12)
        out["dcf"] = {
            "assumptions": {"fcf_start_inr": fcf, "growth_5y": round(growth, 3), "discount_rate": 0.12, "terminal_growth": 0.05, "note": "equity-level FCF; ignores net cash/debt adjustments"},
            "equity_value_vs_market_cap_pct": round((base / mcap - 1) * 100, 1),
            "sensitivity_discount_rate": {f"{int(d*100)}%": round((dcf(d) / mcap - 1) * 100, 1) for d in (0.10, 0.11, 0.12, 0.13, 0.14)},
        }
    return out


# ---------------- research auditor (deterministic) ----------------
_ID = re.compile(r"\b[PTFVNQMRKE]\d{1,3}\b")


def audit(findings: dict[str, dict], adversarial: dict | None, store: EvidenceStore, data_as_of: str | None) -> dict:
    issues: list[dict] = []
    cited_total = uncited = invalid = 0
    for agent, f in findings.items():
        insufficient = f.get("stance") == "insufficient_evidence"
        for p in (f.get("key_points") or []) + (f.get("risks") or []):
            ids = p.get("evidence_ids") or []
            if not ids and not insufficient:
                uncited += 1
                issues.append({"agent": agent, "type": "uncited_claim", "detail": p.get("claim", "")[:160]})
            for i in ids:
                cited_total += 1
                if i not in store.items:
                    invalid += 1
                    issues.append({"agent": agent, "type": "invalid_citation", "detail": f"{i} does not exist"})
        # numbers in claims must appear in cited evidence (loose check on numeric tokens ≥ 3 digits)
        for p in f.get("key_points") or []:
            nums = re.findall(r"\d[\d,]*\.?\d*", p.get("claim", ""))
            ev_text = " ".join(f"{store.items[i].label} {store.items[i].value}" for i in p.get("evidence_ids", []) if i in store.items)
            for n in nums:
                n2 = n.replace(",", "")
                if len(n2.replace(".", "")) >= 3 and n2.rstrip("0").rstrip(".") not in ev_text.replace(",", ""):
                    issues.append({"agent": agent, "type": "unverified_number", "detail": f"{n} not found in cited evidence"})
                    break
    stances = {a: f.get("stance") for a, f in findings.items()}
    pos = [a for a, s in stances.items() if s == "positive"]
    neg = [a for a, s in stances.items() if s == "negative"]
    if pos and neg:
        issues.append({"agent": "*", "type": "disagreement", "detail": f"positive: {', '.join(pos)} vs negative: {', '.join(neg)}"})
    stale = False
    if data_as_of:
        age = datetime.now(timezone.utc) - datetime.fromisoformat(data_as_of)
        stale = age > timedelta(days=4)
        if stale:
            issues.append({"agent": "*", "type": "stale_data", "detail": f"latest price is {age.days} days old"})
    missing = [c for c in ("fundamental", "news", "forecast") if not store.by_category(c)]
    for m in missing:
        issues.append({"agent": "*", "type": "missing_category", "detail": f"no {m} evidence"})
    critical = [o for o in (adversarial or {}).get("objections", []) if o.get("severity") == "critical"]
    severe = invalid > 0 or stale or len(critical) > 0
    return {"passed": not severe and uncited <= 2, "citations_checked": cited_total, "invalid_citations": invalid, "uncited_claims": uncited,
            "critical_objections": len(critical), "stale_data": stale, "missing_categories": missing, "issues": issues[:40]}


# ---------------- research signal engine (deterministic) ----------------
def signal(symbol: str, price: float, price_time: str | None, tech: dict, risk: dict, forecast: dict | None,
           fund: dict | None, audit_result: dict, n_news: int) -> dict:
    comps: list[dict] = []
    t = tech
    ts = 0.0
    ts += 1 if t["trend"]["long"] == "up" else -1 if t["trend"]["long"] == "down" else 0
    ts += 0.5 if t["trend"]["medium"] == "up" else -0.5
    ts += 0.5 if (t["macd_hist"] or 0) > 0 else -0.5
    ts += -0.5 if (t["rsi14"] or 50) > 72 else 0.5 if (t["rsi14"] or 50) < 30 else 0
    ts += 0.5 if t["breakout_55d"] else -1 if t["breakdown_55d"] else 0
    rs = (t.get("relative_strength") or {}).get("vs_nifty_6m_pct")
    if rs is not None:
        ts += 0.5 if rs > 5 else -0.5 if rs < -5 else 0
    comps.append({"component": "technical", "score": round(max(-1, min(1, ts / 3)), 2), "weight": 0.4})
    if fund:
        fs, k = 0.0, 0
        for key, good, bad in (("revenue_growth", 0.10, 0.0), ("earnings_growth", 0.10, 0.0), ("roe", 0.15, 0.08), ("profit_margin", 0.12, 0.03)):
            if fund.get(key) is not None:
                k += 1
                fs += 1 if fund[key] >= good else -1 if fund[key] < bad else 0
        if fund.get("debt_to_equity") is not None:
            k += 1
            fs += 1 if fund["debt_to_equity"] < 50 else -1 if fund["debt_to_equity"] > 150 else 0
        if k >= 3:
            comps.append({"component": "fundamental", "score": round(fs / k, 2), "weight": 0.3})
    if forecast:
        h20 = next((h for h in forecast["horizons"] if h.get("horizon_sessions") == 20), None)
        if h20 and h20.get("directional_probability_up") is not None:
            comps.append({"component": "forecast_20d", "score": round((h20["directional_probability_up"] - 0.5) * 4, 2), "weight": 0.2})
    vol = risk.get("volatility_annual_pct") or 30
    comps.append({"component": "risk_penalty", "score": -1.0 if vol > 50 else -0.5 if vol > 35 else 0.0, "weight": 0.1})
    wsum = sum(c["weight"] for c in comps)
    score = sum(max(-1, min(1, c["score"])) * c["weight"] for c in comps) / (wsum or 1)
    coverage = len([c for c in comps if c["component"] != "risk_penalty"])
    if coverage < 2 or not audit_result["citations_checked"]:
        label = "Insufficient evidence"
    elif audit_result.get("critical_objections"):
        label = "Caution"
    elif score >= 0.35:
        label = "Positive research setup"
    elif score <= -0.35:
        label = "Negative research setup"
    elif score <= -0.15:
        label = "Caution"
    else:
        label = "Neutral / monitor"
    atr = t["atr14"] or price * 0.02
    s1 = t["supports"][0]["level"] if t["supports"] else None
    r1 = t["resistances"][0]["level"] if t["resistances"] else None
    invalidation = round(min(price - 2 * atr, (s1 - 0.5 * atr) if s1 else price), 2)
    h20 = next((h for h in (forecast or {}).get("horizons", []) if h.get("horizon_sessions") == 20 and h.get("status") != "unsupported"), None)
    targets = {"conservative": round(r1, 2) if r1 and r1 > price + atr else round(price + 2 * atr, 2), "extended": h20["price_q90"] if h20 else round(price + 3.5 * atr, 2)}
    rr = round((targets["conservative"] - price) / (price - invalidation), 2) if price > invalidation else None
    return {
        "symbol": symbol, "label": label, "score": round(score, 3), "components": comps, "computed_by": "deterministic rule set v1 (docs/PREDICTION_METHODOLOGY.md)",
        "latest_price": price, "price_time": price_time, "research_horizon": "20 trading sessions",
        "entry_research_range": [round(max(s1 or 0, price - 0.75 * atr), 2), round(price, 2)] if label == "Positive research setup" else None,
        "target_scenarios": targets, "invalidation_level": invalidation, "risk_reward": rr,
        "evidence_coverage": {"components": coverage, "news_items": n_news},
        "review_by": (datetime.now(timezone.utc) + timedelta(days=7)).date().isoformat(),
        "note": "Research classification only — not a buy/sell recommendation. Buy/Sell labels require SEBI RA registration and legal review.",
    }
