"""Central model registry. No other module names a model ID directly."""
from dataclasses import dataclass
from datetime import date
from enum import Enum

from ..core.config import get_settings


class Role(str, Enum):
    COMPLEX_REASONING = "complex_reasoning"
    GENERAL_RESEARCH = "general_research"
    FAST_AGENT = "fast_agent"
    SUMMARIZATION = "summarization"
    CLASSIFICATION = "classification"
    EMBEDDINGS = "embeddings"


@dataclass(frozen=True)
class Price:
    input_per_m: float
    output_per_m: float
    effective_from: date
    free_tier: bool


# USD per 1M tokens, Standard tier, from https://aistudio.google.com/docs/pricing (read 2026-11-28).
# Several rates change on 2026-12-01 / 2027-01-01; both are listed so cost estimates stay right.
PRICES: dict[str, list[Price]] = {
    "gemini-4-carbon": [Price(2.0, 10.0, date(2026, 1, 1), False), Price(4.0, 20.0, date(2026, 12, 1), False)],
    "gemini-4-argon": [Price(2.0, 10.0, date(2026, 1, 1), False), Price(4.0, 20.0, date(2026, 12, 1), False)],
    "gemini-4-neon": [Price(3.0, 15.0, date(2026, 1, 1), False)],
    "gemini-4-hydrogen": [Price(1.5, 7.5, date(2026, 1, 1), True)],
    "gemini-3.8-flash": [Price(0.75, 3.75, date(2026, 1, 1), True), Price(1.5, 7.5, date(2027, 1, 1), True)],
    "gemini-3.6-flash": [Price(0.75, 3.75, date(2026, 1, 1), True), Price(1.5, 7.5, date(2027, 1, 1), True)],
    "gemini-3.5-flash-lite": [Price(0.30, 2.50, date(2026, 1, 1), True)],
    "gemini-3.1-flash-lite": [Price(0.25, 1.50, date(2026, 1, 1), True)],
    "gemini-embedding-2": [Price(0.20, 0.0, date(2026, 1, 1), True)],
    "gemini-embedding-001": [Price(0.15, 0.0, date(2026, 1, 1), True)],
}


def model_for(role: Role) -> str:
    s = get_settings()
    return {
        Role.COMPLEX_REASONING: s.model_complex_reasoning,
        Role.GENERAL_RESEARCH: s.model_general_research,
        Role.FAST_AGENT: s.model_fast_agent,
        Role.SUMMARIZATION: s.model_summarization,
        Role.CLASSIFICATION: s.model_classification,
        Role.EMBEDDINGS: s.model_embeddings,
    }[role]


def fallback_models() -> list[str]:
    return [m.strip() for m in get_settings().model_fallbacks.split(",") if m.strip()]


def price_for(model: str, on: date | None = None) -> Price | None:
    on = on or date.today()
    rows = [p for p in PRICES.get(model, []) if p.effective_from <= on]
    return rows[-1] if rows else None


def estimate_cost(model: str, input_tokens: int, output_tokens: int, on: date | None = None) -> float | None:
    p = price_for(model, on)
    if not p:
        return None
    return (input_tokens * p.input_per_m + output_tokens * p.output_per_m) / 1_000_000


def registry_table() -> list[dict]:
    out = []
    for r in Role:
        m = model_for(r)
        p = price_for(m)
        out.append({"role": r.value, "model": m, "input_per_m_usd": p.input_per_m if p else None,
                    "output_per_m_usd": p.output_per_m if p else None, "free_tier": p.free_tier if p else None,
                    "priced": p is not None})
    return out
