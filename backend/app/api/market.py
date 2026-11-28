"""Phase 5 endpoints: market data, regime, sectors, scanner, models, backtests, macro. Heavy work runs in threads."""
from __future__ import annotations

import asyncio
import json
from dataclasses import fields
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from ..core.config import get_settings
from ..core.security import require_device
from ..market import analytics, backtest as bt, macro, models_registry as mr, store
from ..research import perspectives as pv

router = APIRouter(prefix="/v1", dependencies=[Depends(require_device)])
_refresh_lock = asyncio.Lock()


@router.get("/market-data/freshness")
async def freshness() -> dict:
    return await asyncio.to_thread(store.quality_report)


@router.post("/market-data/refresh")
async def refresh() -> dict:
    if _refresh_lock.locked():
        raise HTTPException(409, {"code": "busy", "message": "A refresh is already running"})
    async with _refresh_lock:
        r = await store.ingest()
        analytics._scan_cache.update(at=None, rows=None)
        r["forecasts"] = await asyncio.to_thread(mr.resolve_due)
        return r


@router.get("/market/regime")
async def regime() -> dict:
    try:
        return await asyncio.to_thread(analytics.market_regime)
    except RuntimeError as e:
        raise HTTPException(409, {"code": "no_data", "message": str(e)}) from e


@router.get("/market/sectors")
async def sectors() -> dict:
    return await asyncio.to_thread(analytics.sector_rotation)


@router.get("/scanner/{kind}")
async def scanner(kind: str, sector: str | None = None, cap: Literal["Large", "Mid"] | None = None, min_price: float | None = Query(None, ge=0),
                  max_price: float | None = Query(None, ge=0), min_adv_cr: float | None = Query(None, ge=0), sort: str = "rs_3m_vs_nifty_pct",
                  page: int = Query(1, ge=1, le=100), page_size: int = Query(25, ge=1, le=100)) -> dict:
    try:
        return await asyncio.to_thread(analytics.scan, kind, sector=sector, cap=cap, min_price=min_price, max_price=max_price,
                                       min_adv_cr=min_adv_cr, sort=sort, page=page, page_size=page_size)
    except ValueError as e:
        raise HTTPException(404, {"code": "unknown_scan", "message": str(e), "available": analytics.SCANS + list(analytics.UNAVAILABLE_SCANS)}) from e


@router.get("/predictions/{symbol}")
async def prediction(symbol: str) -> dict:
    """Multi-perspective forecast from the stored history; logged to the forecast registry for later evaluation."""
    sym = symbol.upper() if "." in symbol or symbol.startswith("^") else f"{symbol.upper()}.NS"
    h = await asyncio.to_thread(store.history, sym)
    if len(h) < 400:
        raise HTTPException(404, {"code": "no_history", "message": f"{sym} not in the market-data store (or <400 sessions). Refresh market data or use /v1/research/predict."})
    ix = await asyncio.to_thread(store.history, "^NSEI")
    from ..research import quant
    out = await asyncio.to_thread(pv.predict, h, sym, ix, quant.technicals(h, ix))
    await asyncio.to_thread(mr.log_prediction, out, "live")
    out["price_time"] = h[-1]["date"]
    return out


@router.get("/predictions/{symbol}/history")
async def prediction_history(symbol: str, limit: int = Query(200, ge=1, le=1000)) -> list[dict]:
    sym = symbol.upper() if "." in symbol or symbol.startswith("^") else f"{symbol.upper()}.NS"
    return await asyncio.to_thread(mr.history, sym, limit)


@router.get("/models/health")
async def models_health(source: Literal["live", "replay"] | None = None) -> dict:
    await asyncio.to_thread(mr.resolve_due)
    return await asyncio.to_thread(mr.health, source)


class ReplayIn(BaseModel):
    symbols: list[str] = Field(min_length=1, max_length=20)
    months: int = Field(12, ge=1, le=36)


@router.post("/models/replay")
async def models_replay(body: ReplayIn) -> dict:
    return await asyncio.to_thread(mr.replay, body.symbols, body.months, 10)


class BacktestIn(BaseModel):
    strategy: Literal["sma_cross", "rsi_reversion", "macd_momentum", "breakout", "trend_following", "relative_strength_rotation"]
    symbol: str = Field("RELIANCE.NS", max_length=25)
    start: str | None = None
    end: str | None = None
    capital: float = Field(1_000_000, ge=10_000, le=1e10)
    fast: int = Field(20, ge=2, le=250)
    slow: int = Field(50, ge=5, le=400)
    rsi_entry: float = Field(30, ge=1, le=99)
    rsi_exit: float = Field(55, ge=1, le=99)
    breakout_n: int = Field(55, ge=5, le=250)
    breakout_exit_m: int = Field(20, ge=2, le=250)
    stop_pct: float | None = Field(None, ge=0.5, le=50)
    top_n: int = Field(5, ge=1, le=20)
    lookback: int = Field(126, ge=20, le=252)
    rebalance_sessions: int = Field(21, ge=5, le=126)
    min_adv_cr: float = Field(5, ge=0)
    slippage_bps: float = Field(5, ge=0, le=200)
    brokerage_pct: float = Field(0.03, ge=0, le=1)


def _params(b: BacktestIn) -> bt.Params:
    names = {f.name for f in fields(bt.Params)}
    kw = {k: v for k, v in b.model_dump().items() if k in names}
    return bt.Params(**kw, costs=bt.Costs(slippage_bps=b.slippage_bps, brokerage_pct=b.brokerage_pct))


@router.post("/backtests")
async def run_backtest(body: BacktestIn) -> dict:
    try:
        r = await asyncio.to_thread(bt.run, _params(body))
    except ValueError as e:
        raise HTTPException(422, {"code": "invalid_backtest", "message": str(e)}) from e
    d = get_settings().data_dir / "backtests"
    d.mkdir(exist_ok=True)
    (d / f"{r['backtest_id']}.json").write_text(json.dumps(r), encoding="utf-8")
    return r


@router.get("/backtests/{backtest_id}")
async def get_backtest(backtest_id: str) -> dict:
    if not backtest_id.startswith("bt_") or not backtest_id[3:].isalnum():
        raise HTTPException(400, "bad id")
    p = get_settings().data_dir / "backtests" / f"{backtest_id}.json"
    if not p.exists():
        raise HTTPException(404, "not found")
    return json.loads(p.read_text(encoding="utf-8"))


class RobustIn(BacktestIn):
    grid: dict[str, list[float]] = Field(default_factory=lambda: {"fast": [10, 20, 30], "slow": [50, 100, 200]})


@router.post("/backtests/robustness")
async def robustness(body: RobustIn) -> dict:
    allowed = {"fast", "slow", "rsi_entry", "rsi_exit", "breakout_n", "breakout_exit_m", "top_n", "lookback", "rebalance_sessions"}
    if not set(body.grid) <= allowed or sum(len(v) for v in body.grid.values()) > 15:
        raise HTTPException(422, {"code": "bad_grid", "message": f"grid keys must be in {sorted(allowed)}, ≤15 values in total"})
    grid = {k: [int(x) for x in v] for k, v in body.grid.items()}
    try:
        return await asyncio.to_thread(bt.robustness, _params(body), grid)
    except ValueError as e:
        raise HTTPException(422, {"code": "invalid", "message": str(e)}) from e


@router.get("/macro/overview")
async def macro_overview() -> dict:
    return await asyncio.to_thread(macro.overview)
