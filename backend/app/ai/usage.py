"""Usage accounting, daily budget and per-minute rate limiting for AI calls (persisted to data/ai_usage.jsonl)."""
import json
import threading
import time
from collections import deque
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timezone

from ..core.config import get_settings
from .registry import estimate_cost


class BudgetExceeded(RuntimeError):
    pass


class RateLimited(RuntimeError):
    pass


@dataclass
class UsageRecord:
    ts: str
    request_id: str
    model: str
    role: str
    input_tokens: int
    output_tokens: int
    thought_tokens: int
    est_cost_usd: float | None
    ok: bool
    error: str | None = None


@dataclass
class UsageTracker:
    _lock: threading.Lock = field(default_factory=threading.Lock)
    _recent: deque = field(default_factory=deque)

    @property
    def _file(self):
        return get_settings().data_dir / "ai_usage.jsonl"

    def seconds_until_slot(self) -> float:
        s = get_settings()
        now = time.monotonic()
        with self._lock:
            while self._recent and now - self._recent[0] > 60:
                self._recent.popleft()
            if len(self._recent) < s.ai_requests_per_minute:
                return 0.0
            return 60 - (now - self._recent[0]) + 0.05

    def check_allowed(self) -> None:
        s = get_settings()
        now = time.monotonic()
        with self._lock:
            while self._recent and now - self._recent[0] > 60:
                self._recent.popleft()
            if len(self._recent) >= s.ai_requests_per_minute:
                raise RateLimited(f"AI rate limit: max {s.ai_requests_per_minute} requests/minute")
            spent = self.today_cost()
            if spent >= s.ai_daily_budget_usd:
                raise BudgetExceeded(f"Daily AI budget of ${s.ai_daily_budget_usd:.2f} reached (spent ~${spent:.4f})")
            self._recent.append(now)

    def record(self, *, request_id: str, model: str, role: str, input_tokens: int, output_tokens: int,
               thought_tokens: int = 0, ok: bool = True, error: str | None = None) -> UsageRecord:
        # thinking tokens are billed as output tokens
        rec = UsageRecord(datetime.now(timezone.utc).isoformat(), request_id, model, role, input_tokens, output_tokens,
                          thought_tokens, estimate_cost(model, input_tokens, output_tokens + thought_tokens), ok, error)
        with self._lock, self._file.open("a", encoding="utf-8") as f:
            f.write(json.dumps(asdict(rec)) + "\n")
        return rec

    def records(self, day: date | None = None) -> list[dict]:
        if not self._file.exists():
            return []
        d = (day or datetime.now(timezone.utc).date()).isoformat()
        out = []
        for line in self._file.read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(line)
            except json.JSONDecodeError:
                continue
            if r["ts"].startswith(d):
                out.append(r)
        return out

    def today_cost(self) -> float:
        return sum(r.get("est_cost_usd") or 0 for r in self.records())

    def summary(self) -> dict:
        rs = self.records()
        return {
            "date_utc": datetime.now(timezone.utc).date().isoformat(), "requests": len(rs), "errors": sum(not r["ok"] for r in rs),
            "input_tokens": sum(r["input_tokens"] for r in rs), "output_tokens": sum(r["output_tokens"] + r.get("thought_tokens", 0) for r in rs),
            "est_cost_usd": round(self.today_cost(), 6), "daily_budget_usd": get_settings().ai_daily_budget_usd,
            "note": "Estimated from published Standard-tier prices; free-tier usage may cost $0. Check AI Studio billing for actuals.",
        }


usage = UsageTracker()
