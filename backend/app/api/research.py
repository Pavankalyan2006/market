"""Research endpoints: multi-agent report, forecast-only, and saved runs."""
from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..ai.provider import AINotConfigured, ProviderUnavailable
from ..ai.usage import BudgetExceeded, RateLimited
from ..core.config import get_settings
from ..core.security import require_device
from ..market_data import yahoo
from ..research import forecast as fc
from ..research.graph import run_research

router = APIRouter(prefix="/v1/research", dependencies=[Depends(require_device)])
_running: dict[str, asyncio.Task] = {}


class RunIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=25)


@router.post("/run")
async def run(body: RunIn) -> dict:
    try:
        return await run_research(body.symbol)
    except AINotConfigured as e:
        raise HTTPException(503, {"code": "gemini_not_configured", "message": str(e)}) from e
    except (BudgetExceeded, RateLimited) as e:
        raise HTTPException(429, {"code": "ai_limited", "message": str(e)}) from e
    except ProviderUnavailable as e:
        raise HTTPException(503, {"code": "ai_busy", "message": str(e)}) from e
    except RuntimeError as e:
        raise HTTPException(422, {"code": "data_unavailable", "message": str(e)}) from e


@router.get("/forecast/{symbol}")
async def forecast(symbol: str) -> dict:
    sym = yahoo.normalize_symbol(symbol)
    ch = await yahoo.chart(sym, "5y", "1d")
    try:
        return await asyncio.to_thread(fc.evaluate_and_forecast, ch["candles"], sym)
    except ValueError as e:
        raise HTTPException(422, {"code": "insufficient_history", "message": str(e)}) from e


@router.get("/runs")
async def runs(symbol: str | None = None, limit: int = 20) -> list[dict]:
    d = get_settings().data_dir / "research"
    out = []
    for p in sorted(d.glob("rr_*.json"), reverse=True) if d.exists() else []:
        r = json.loads(p.read_text(encoding="utf-8"))
        if symbol and r["symbol"] != yahoo.normalize_symbol(symbol):
            continue
        out.append({"run_id": r["run_id"], "symbol": r["symbol"], "generated_at": r["generated_at"], "label": r["signal"]["label"], "duration_seconds": r["duration_seconds"]})
        if len(out) >= limit:
            break
    return out


@router.get("/runs/{run_id}")
async def get_run(run_id: str) -> dict:
    if not run_id.startswith("rr_") or "/" in run_id or "\\" in run_id or ".." in run_id:
        raise HTTPException(400, "bad run id")
    p = get_settings().data_dir / "research" / f"{run_id}.json"
    if not p.exists():
        raise HTTPException(404, "run not found")
    return json.loads(p.read_text(encoding="utf-8"))
