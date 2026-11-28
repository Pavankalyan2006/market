"""Evidence: every fact an agent may use, with an ID, value, source, timestamp and data class.

Agents may only cite evidence IDs that exist here; the auditor verifies this. Numbers in evidence are produced by
deterministic code (numpy/sklearn) or come verbatim from a data provider — never from an LLM.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field

DataClass = Literal["delayed", "end_of_day", "historical", "periodic_filing", "news_publication", "derived", "model_output"]


class Evidence(BaseModel):
    id: str
    category: Literal["price", "technical", "fundamental", "valuation", "news", "quant", "forecast", "risk", "market", "event"]
    label: str
    value: Any
    source: str
    as_of: str | None = None          # timestamp of the underlying data
    data_class: DataClass
    url: str | None = None
    note: str | None = None


class EvidenceStore(BaseModel):
    items: dict[str, Evidence] = Field(default_factory=dict)
    counters: dict[str, int] = Field(default_factory=dict)

    def add(self, category: str, label: str, value: Any, *, source: str, data_class: DataClass, as_of: str | None = None,
            url: str | None = None, note: str | None = None) -> str:
        prefix = {"price": "P", "technical": "T", "fundamental": "F", "valuation": "V", "news": "N", "quant": "Q",
                  "forecast": "M", "risk": "R", "market": "K", "event": "E"}[category]
        n = self.counters.get(prefix, 0) + 1
        self.counters[prefix] = n
        eid = f"{prefix}{n}"
        self.items[eid] = Evidence(id=eid, category=category, label=label, value=value, source=source, as_of=as_of,  # type: ignore[arg-type]
                                   data_class=data_class, url=url, note=note)
        return eid

    def by_category(self, *cats: str) -> list[Evidence]:
        return [e for e in self.items.values() if e.category in cats]

    def brief(self, *cats: str) -> str:
        """Compact, citation-ready text block given to an agent (only the categories it is authorised to see)."""
        lines = []
        for e in self.by_category(*cats):
            v = e.value if not isinstance(e.value, float) else round(e.value, 4)
            lines.append(f"[{e.id}] {e.label}: {v} (source: {e.source}; as of {e.as_of or 'n/a'}; {e.data_class})")
        return "\n".join(lines) or "(no evidence available in this category)"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()
