"""Independent research agents. Each is a separate Gemini call with its own schema, evidence scope, timeout and log.

Agents never fetch data themselves: the deterministic data node gathers everything once, and each agent is given only
the evidence categories it is authorised to see (its "tools"). They must cite evidence IDs for every claim.
"""
from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, Field

from ..ai.registry import Role
from ..ai.service import get_provider
from .evidence import EvidenceStore

log = logging.getLogger("marketmind.agents")


class Point(BaseModel):
    claim: str = Field(max_length=400)
    evidence_ids: list[str] = Field(default_factory=list, max_length=8)


class AgentFinding(BaseModel):
    stance: Literal["positive", "negative", "neutral", "mixed", "insufficient_evidence"]
    confidence: Literal["low", "medium", "high"]
    summary: str = Field(max_length=700)
    key_points: list[Point] = Field(max_length=6)
    risks: list[Point] = Field(default_factory=list, max_length=5)
    uncertainties: list[str] = Field(default_factory=list, max_length=5)


class Objection(BaseModel):
    target_agent: str
    objection: str = Field(max_length=400)
    severity: Literal["minor", "material", "critical"]
    evidence_ids: list[str] = Field(default_factory=list, max_length=8)


class AdversarialReview(BaseModel):
    objections: list[Objection] = Field(max_length=10)
    missing_evidence: list[str] = Field(default_factory=list, max_length=6)
    overall: str = Field(max_length=600)


class FinalReport(BaseModel):
    headline: str = Field(max_length=200)
    business_overview: str = Field(max_length=800)
    bull_case: list[Point] = Field(max_length=5)
    base_case: str = Field(max_length=500)
    bear_case: list[Point] = Field(max_length=5)
    key_risks: list[Point] = Field(max_length=6)
    agent_disagreements: list[str] = Field(default_factory=list, max_length=6)
    what_would_change_the_view: list[str] = Field(max_length=5)
    open_questions: list[str] = Field(default_factory=list, max_length=5)
    research_confidence: Literal["low", "medium", "high"]


@dataclass(frozen=True)
class AgentSpec:
    key: str
    name: str
    role_prompt: str
    evidence: tuple[str, ...]
    model_role: Role = Role.FAST_AGENT
    timeout_s: int = 90


SPECS: dict[str, AgentSpec] = {s.key: s for s in [
    AgentSpec("market", "Market Intelligence", "Assess the Indian market regime (strong bullish/bullish/neutral/cautious/bearish/high volatility) and how it bears on this stock.", ("market",)),
    AgentSpec("fundamental", "Fundamental Analysis", "Assess business quality, growth, margins, returns on capital, leverage, cash flow and multi-year trends. If fundamentals are missing, say so and use stance insufficient_evidence.", ("fundamental",)),
    AgentSpec("technical", "Technical Analysis", "Assess trend (short/medium/long), momentum, volatility, volume, relative strength, support/resistance and breakout/breakdown status using the computed indicators only.", ("price", "technical")),
    AgentSpec("news", "News Intelligence", "Identify material developments, catalysts (positive/negative), and flag rumours or unverified claims. Prefer primary sources. Note headline dates.", ("news",)),
    AgentSpec("sentiment", "Sentiment Analysis", "Separate news tone from price/volume evidence. Detect hype, panic, stale stories or concentrated sentiment. Never treat opinion as fact.", ("news", "technical")),
    AgentSpec("quant", "Quantitative Research", "Interpret returns, volatility, beta, drawdowns, relative strength and the validated forecast metrics. State which forecasts are validated vs baseline-only.", ("quant", "risk", "forecast")),
    AgentSpec("valuation", "Valuation", "Assess valuation using the provided multiples, scenario and DCF outputs with their stated assumptions. Do not invent multiples or peer data.", ("valuation", "fundamental")),
    AgentSpec("event", "Event Intelligence", "List upcoming or recent events (results dates, corporate actions, announcements) with their date confidence. Do not invent dates.", ("event", "news")),
    AgentSpec("risk", "Risk Management", "Assess volatility, gap risk, liquidity, drawdown, beta, event risk, data-quality and model risk.", ("risk", "quant", "event")),
]}

SYSTEM = ("You are one independent agent in MarketMind's research pipeline for Indian equities. Use ONLY the evidence lines given; "
          "cite evidence IDs like [T3] in evidence_ids for every key point. Never state a number that is not in the evidence. "
          "If evidence is thin or missing, use stance 'insufficient_evidence' and low confidence. This is research, not advice.")


@dataclass
class AgentResult:
    key: str
    name: str
    status: Literal["ok", "failed", "timeout"]
    finding: dict | None
    error: str | None
    model_role: str
    seconds: float


async def run_agent(spec: AgentSpec, symbol: str, store: EvidenceStore) -> AgentResult:
    t0 = time.time()
    prompt = (f"Stock: {symbol}\nYour task: {spec.role_prompt}\n\nEVIDENCE YOU MAY USE:\n{store.brief(*spec.evidence)}")
    try:
        f = await asyncio.wait_for(get_provider().generate_structured_output(prompt, AgentFinding, role=spec.model_role, system=SYSTEM), spec.timeout_s)
        log.info("agent %s ok in %.1fs", spec.key, time.time() - t0)
        return AgentResult(spec.key, spec.name, "ok", f.model_dump(), None, spec.model_role.value, round(time.time() - t0, 2))
    except asyncio.TimeoutError:
        return AgentResult(spec.key, spec.name, "timeout", None, f"timed out after {spec.timeout_s}s", spec.model_role.value, round(time.time() - t0, 2))
    except Exception as e:
        log.warning("agent %s failed: %s", spec.key, type(e).__name__)
        return AgentResult(spec.key, spec.name, "failed", None, f"{type(e).__name__}: {str(e)[:200]}", spec.model_role.value, round(time.time() - t0, 2))


async def run_adversarial(symbol: str, findings: dict[str, dict], store: EvidenceStore) -> AgentResult:
    t0 = time.time()
    import json
    prompt = (f"Stock: {symbol}\nChallenge the other agents' conclusions. Look for missing negative evidence, contradictions, weak assumptions, "
              f"overfitting, stale data, excessive optimism or pessimism, and unpriced risks. Cite evidence IDs.\n\n"
              f"AGENT FINDINGS:\n{json.dumps(findings)[:12000]}\n\nALL EVIDENCE:\n{store.brief('price','technical','fundamental','valuation','news','quant','forecast','risk','market','event')[:16000]}")
    try:
        r = await asyncio.wait_for(get_provider().generate_structured_output(prompt, AdversarialReview, role=Role.COMPLEX_REASONING, system=SYSTEM), 120)
        return AgentResult("adversarial", "Adversarial Research", "ok", r.model_dump(), None, Role.COMPLEX_REASONING.value, round(time.time() - t0, 2))
    except asyncio.TimeoutError:
        return AgentResult("adversarial", "Adversarial Research", "timeout", None, "timed out", Role.COMPLEX_REASONING.value, round(time.time() - t0, 2))
    except Exception as e:
        return AgentResult("adversarial", "Adversarial Research", "failed", None, f"{type(e).__name__}: {str(e)[:200]}", Role.COMPLEX_REASONING.value, round(time.time() - t0, 2))


async def run_final(symbol: str, findings: dict, adversarial: dict | None, audit: dict, signal: dict, store: EvidenceStore) -> AgentResult:
    t0 = time.time()
    import json
    prompt = (f"Stock: {symbol}\nWrite the final research report. The research signal below was computed by deterministic rules; explain it, do not change it. "
              f"Weight evidence by reliability, recency and independence; do not average opinions. Surface agent disagreements and adversarial objections explicitly. "
              f"Cite evidence IDs.\n\nSIGNAL:\n{json.dumps(signal)}\n\nAGENT FINDINGS:\n{json.dumps(findings)[:12000]}\n\nADVERSARIAL REVIEW:\n{json.dumps(adversarial)[:4000]}"
              f"\n\nAUDIT:\n{json.dumps(audit)[:3000]}\n\nEVIDENCE:\n{store.brief('price','fundamental','valuation','news','forecast','risk','event')[:12000]}")
    try:
        r = await asyncio.wait_for(get_provider().generate_structured_output(prompt, FinalReport, role=Role.COMPLEX_REASONING, system=SYSTEM), 150)
        return AgentResult("final", "Final Intelligence", "ok", r.model_dump(), None, Role.COMPLEX_REASONING.value, round(time.time() - t0, 2))
    except asyncio.TimeoutError:
        return AgentResult("final", "Final Intelligence", "timeout", None, "timed out", Role.COMPLEX_REASONING.value, round(time.time() - t0, 2))
    except Exception as e:
        return AgentResult("final", "Final Intelligence", "failed", None, f"{type(e).__name__}: {str(e)[:200]}", Role.COMPLEX_REASONING.value, round(time.time() - t0, 2))
