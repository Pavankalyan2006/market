"""Historical backtesting engine (simulated; never connected to a broker).

Execution: a signal computed on day t's close is filled at day t+1's OPEN ± slippage. No look-ahead.
Costs (Indian equity delivery, configurable): brokerage (pct, capped per order), STT 0.1% both sides, exchange
transaction charge 0.00297%, SEBI fee ₹10/crore, stamp duty 0.015% on buys, GST 18% on brokerage+exchange+SEBI.
Taxes on gains (STCG/LTCG) are NOT modelled. Universe strategies use TODAY's universe → survivorship bias (disclosed).
"""
from __future__ import annotations

import itertools
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone

import numpy as np

from . import store
from .universe import UNIVERSE

STRATEGIES = {
    "sma_cross": "Buy when fast SMA crosses above slow SMA; sell on the cross below.",
    "rsi_reversion": "Buy when RSI(14) < entry; sell when RSI > exit.",
    "macd_momentum": "Buy on MACD crossing above signal while above the 200-DMA; sell on cross below.",
    "breakout": "Buy on close above prior N-session high; sell on close below prior M-session low.",
    "trend_following": "Hold while close > SMA(slow) and SMA(fast) > SMA(slow); otherwise cash.",
    "relative_strength_rotation": "Universe: every rebalance, hold the top-N stocks by lookback return (equal weight).",
}


@dataclass
class Costs:
    brokerage_pct: float = 0.03
    brokerage_cap_inr: float = 20.0
    stt_pct: float = 0.1
    exchange_pct: float = 0.00297
    sebi_per_crore: float = 10.0
    stamp_buy_pct: float = 0.015
    gst_pct: float = 18.0
    slippage_bps: float = 5.0

    def charges(self, value: float, buy: bool) -> float:
        brk = min(value * self.brokerage_pct / 100, self.brokerage_cap_inr)
        exch = value * self.exchange_pct / 100
        sebi = value * self.sebi_per_crore / 1e7
        return brk + exch + sebi + value * self.stt_pct / 100 + (value * self.stamp_buy_pct / 100 if buy else 0) + (brk + exch + sebi) * self.gst_pct / 100


@dataclass
class Params:
    strategy: str = "sma_cross"
    symbol: str = "RELIANCE.NS"
    start: str | None = None
    end: str | None = None
    capital: float = 1_000_000
    fast: int = 20
    slow: int = 50
    rsi_entry: float = 30
    rsi_exit: float = 55
    breakout_n: int = 55
    breakout_exit_m: int = 20
    stop_pct: float | None = None
    top_n: int = 5
    lookback: int = 126
    rebalance_sessions: int = 21
    min_adv_cr: float = 5.0
    benchmark: str = "^NSEI"
    costs: Costs = field(default_factory=Costs)


def _sma(x, n):
    out = np.full(len(x), np.nan)
    if len(x) >= n:
        cs = np.cumsum(np.insert(x, 0, 0))
        out[n - 1:] = (cs[n:] - cs[:-n]) / n
    return out


def _rsi(c, n=14):
    d = np.diff(c, prepend=c[0])
    up, dn = np.clip(d, 0, None), np.clip(-d, 0, None)
    au, ad = np.full(len(c), np.nan), np.full(len(c), np.nan)
    if len(c) > n:
        au[n], ad[n] = up[1:n + 1].mean(), dn[1:n + 1].mean()
        for i in range(n + 1, len(c)):
            au[i] = (au[i - 1] * (n - 1) + up[i]) / n
            ad[i] = (ad[i - 1] * (n - 1) + dn[i]) / n
    return 100 - 100 / (1 + au / np.where(ad == 0, 1e-12, ad))


def _ema(x, n):
    k, out = 2 / (n + 1), np.empty(len(x))
    out[0] = x[0]
    for i in range(1, len(x)):
        out[i] = x[i] * k + out[i - 1] * (1 - k)
    return out


def _signals(p: Params, o, h, l, c) -> np.ndarray:
    """1 = want long at next open, 0 = want flat, nan = no change. Uses data up to and including day t only."""
    n = len(c)
    want = np.full(n, np.nan)
    if p.strategy == "sma_cross":
        f, s = _sma(c, p.fast), _sma(c, p.slow)
        for t in range(1, n):
            if np.isnan(s[t - 1]):
                continue
            if f[t - 1] <= s[t - 1] and f[t] > s[t]:
                want[t] = 1
            elif f[t - 1] >= s[t - 1] and f[t] < s[t]:
                want[t] = 0
    elif p.strategy == "rsi_reversion":
        r = _rsi(c)
        want[r < p.rsi_entry] = 1
        want[r > p.rsi_exit] = 0
    elif p.strategy == "macd_momentum":
        m = _ema(c, 12) - _ema(c, 26)
        sg = _ema(m, 9)
        s200 = _sma(c, 200)
        for t in range(1, n):
            if (m[t - 1] - sg[t - 1]) <= 0 < (m[t] - sg[t]) and not np.isnan(s200[t]) and c[t] > s200[t]:
                want[t] = 1
            elif (m[t - 1] - sg[t - 1]) >= 0 > (m[t] - sg[t]):
                want[t] = 0
    elif p.strategy == "breakout":
        for t in range(p.breakout_n, n):
            if c[t] > h[t - p.breakout_n:t].max():
                want[t] = 1
            elif c[t] < l[t - p.breakout_exit_m:t].min():
                want[t] = 0
    elif p.strategy == "trend_following":
        f, s = _sma(c, p.fast), _sma(c, p.slow)
        ok = ~np.isnan(s)
        want[ok] = ((c[ok] > s[ok]) & (f[ok] > s[ok])).astype(float)
    return want


def _metrics(equity: np.ndarray, dates: list[str], bench: np.ndarray | None, trades: list[dict], exposure_days: int, turnover_value: float, capital: float) -> dict:
    r = np.diff(equity) / equity[:-1]
    years = max(len(equity) / 252, 1 / 252)
    rf = 0.065 / 252
    downside = r[r < rf] - rf
    peak = np.maximum.accumulate(equity)
    dd = equity / peak - 1
    mdd = float(dd.min())
    cagr = float((equity[-1] / equity[0]) ** (1 / years) - 1)
    wins = [t for t in trades if t["pnl"] > 0]
    losses = [t for t in trades if t["pnl"] <= 0]
    gw, gl = sum(t["pnl"] for t in wins), -sum(t["pnl"] for t in losses)
    monthly: dict[str, float] = {}
    yearly: dict[str, float] = {}
    for i in range(1, len(equity)):
        monthly[dates[i][:7]] = monthly.get(dates[i][:7], 1.0) * (1 + r[i - 1])
        yearly[dates[i][:4]] = yearly.get(dates[i][:4], 1.0) * (1 + r[i - 1])
    out = {
        "total_return_pct": round((equity[-1] / equity[0] - 1) * 100, 2), "cagr_pct": round(cagr * 100, 2),
        "volatility_pct": round(float(r.std() * np.sqrt(252) * 100), 2),
        "sharpe": round(float((r.mean() - rf) / r.std() * np.sqrt(252)), 2) if r.std() > 0 else None,
        "sortino": round(float((r.mean() - rf) / np.sqrt(np.mean(downside ** 2)) * np.sqrt(252)), 2) if len(downside) else None,
        "max_drawdown_pct": round(mdd * 100, 2), "calmar": round(cagr / abs(mdd), 2) if mdd < 0 else None,
        "trades": len(trades), "win_rate_pct": round(len(wins) / len(trades) * 100, 1) if trades else None,
        "profit_factor": round(gw / gl, 2) if gl > 0 else None, "avg_win_inr": round(gw / len(wins)) if wins else None,
        "avg_loss_inr": round(-gl / len(losses)) if losses else None,
        "avg_holding_days": round(float(np.mean([t["holding_days"] for t in trades])), 1) if trades else None,
        "exposure_pct": round(exposure_days / len(equity) * 100, 1), "turnover_x_per_year": round(turnover_value / capital / years, 2),
        "monthly_returns_pct": {k: round((v - 1) * 100, 2) for k, v in monthly.items()}, "yearly_returns_pct": {k: round((v - 1) * 100, 2) for k, v in yearly.items()},
        "drawdown_curve": [{"date": d, "dd_pct": round(float(x) * 100, 2)} for d, x in list(zip(dates, dd))[::3]],
        "equity_curve": [{"date": d, "value": round(float(v))} for d, v in list(zip(dates, equity))[::3]],
    }
    if bench is not None and not np.isnan(bench).all():
        b = bench / bench[0] * capital
        out["benchmark_return_pct"] = round((b[-1] / b[0] - 1) * 100, 2)
        out["benchmark_cagr_pct"] = round(((b[-1] / b[0]) ** (1 / years) - 1) * 100, 2)
        out["excess_return_pct"] = round(out["total_return_pct"] - out["benchmark_return_pct"], 2)
        out["benchmark_curve"] = [{"date": d, "value": round(float(v))} for d, v in list(zip(dates, b))[::3]]
    return out


def _bench(dates: list[str], sym: str) -> np.ndarray:
    m = {x["date"]: x["c"] for x in store.history(sym)}
    arr = np.array([m.get(d, np.nan) for d in dates], float)
    for i in range(1, len(arr)):
        if np.isnan(arr[i]):
            arr[i] = arr[i - 1]
    return arr


def _close_trade(trades, dates, entry_i, t, qty, entry, fill, costs, reason):
    ch = costs.charges(qty * fill, False)
    trades.append({"entry_date": dates[entry_i], "exit_date": dates[t], "entry": round(entry, 2), "exit": round(fill, 2), "qty": qty,
                   "pnl": round(qty * (fill - entry) - ch - costs.charges(qty * entry, True), 2), "return_pct": round((fill / entry - 1) * 100, 2),
                   "holding_days": t - entry_i, "reason": reason})
    return ch


def run(p: Params) -> dict:
    if p.strategy not in STRATEGIES:
        raise ValueError(f"unknown strategy {p.strategy}")
    if p.strategy == "relative_strength_rotation":
        return _run_rotation(p)
    hist = [x for x in store.history(p.symbol) if (not p.start or x["date"] >= p.start) and (not p.end or x["date"] <= p.end)]
    if len(hist) < 220:
        raise ValueError("need at least 220 sessions in the selected window")
    o, h, l, c = (np.array([x[k] for x in hist]) for k in ("o", "h", "l", "c"))
    dates = [x["date"] for x in hist]
    want = _signals(p, o, h, l, c)
    cash, qty, entry, entry_i, costs_total, turnover = p.capital, 0, 0.0, 0, 0.0, 0.0
    trades, equity, exposure = [], [], 0
    slip = p.costs.slippage_bps / 1e4
    pending = None
    for t in range(len(c)):
        if pending is not None:
            if pending == 1 and qty == 0:
                fill = o[t] * (1 + slip)
                q = int(cash / (fill * 1.003))
                if q > 0:
                    ch = p.costs.charges(q * fill, True)
                    cash -= q * fill + ch
                    costs_total += ch
                    turnover += q * fill
                    qty, entry, entry_i = q, fill, t
            elif pending == 0 and qty > 0:
                fill = o[t] * (1 - slip)
                ch = _close_trade(trades, dates, entry_i, t, qty, entry, fill, p.costs, "signal")
                cash += qty * fill - ch
                costs_total += ch
                turnover += qty * fill
                qty = 0
            pending = None
        if qty > 0 and p.stop_pct and l[t] <= entry * (1 - p.stop_pct / 100):
            fill = min(o[t], entry * (1 - p.stop_pct / 100)) * (1 - slip)
            ch = _close_trade(trades, dates, entry_i, t, qty, entry, fill, p.costs, "stop")
            cash += qty * fill - ch
            costs_total += ch
            turnover += qty * fill
            qty = 0
        if not np.isnan(want[t]) and ((want[t] == 1 and qty == 0) or (want[t] == 0 and qty > 0)):
            pending = want[t]
        exposure += qty > 0
        equity.append(cash + qty * c[t])
    if qty > 0:
        trades.append({"entry_date": dates[entry_i], "exit_date": dates[-1], "entry": round(entry, 2), "exit": round(float(c[-1]), 2), "qty": qty,
                       "pnl": round(qty * (c[-1] - entry), 2), "return_pct": round((c[-1] / entry - 1) * 100, 2), "holding_days": len(c) - 1 - entry_i, "reason": "open at end (marked to market)"})
    res = _metrics(np.array(equity, float), dates, _bench(dates, p.benchmark), trades, exposure, turnover, p.capital)
    return _wrap(p, res, trades, costs_total, dates)


def _run_rotation(p: Params) -> dict:
    syms = [u[0] for u in UNIVERSE]
    dates, cl = store.closes_frame(["^NSEI", *syms])
    hist = {s: store.history(s) for s in syms}
    op = {s: {x["date"]: x["o"] for x in hist[s]} for s in syms}
    val_traded = {s: {x["date"]: x["c"] * x["v"] for x in hist[s]} for s in syms}
    keep = [i for i, d in enumerate(dates) if not np.isnan(cl["^NSEI"][i]) and (not p.start or d >= p.start) and (not p.end or d <= p.end)]
    dates = [dates[i] for i in keep]
    C = {s: cl[s][keep] for s in syms}
    if len(dates) < p.lookback + 50:
        raise ValueError("window too short for the lookback")
    cash, pos = p.capital, {}
    slip = p.costs.slippage_bps / 1e4
    equity, trades, costs_total, turnover, exposure = [], [], 0.0, 0.0, 0
    for t in range(len(dates)):
        if t >= p.lookback and (t - p.lookback) % p.rebalance_sessions == 0 and t + 1 < len(dates):
            scores = {}
            for s in syms:
                a, b = C[s][t - p.lookback], C[s][t]
                vals = [val_traded[s].get(d) for d in dates[max(0, t - 20):t + 1]]
                vals = [v for v in vals if v is not None]
                if not np.isnan(a) and not np.isnan(b) and vals and np.mean(vals) >= p.min_adv_cr * 1e7:
                    scores[s] = b / a - 1
            top = [s for s, _ in sorted(scores.items(), key=lambda kv: -kv[1])[:p.top_n]]
            d1 = dates[t + 1]
            for s in list(pos):
                if s not in top:
                    q, ep, ei = pos.pop(s)
                    fill = op[s].get(d1, C[s][t]) * (1 - slip)
                    ch = p.costs.charges(q * fill, False)
                    cash += q * fill - ch
                    costs_total += ch
                    turnover += q * fill
                    trades.append({"symbol": s, "entry_date": dates[ei], "exit_date": d1, "entry": round(ep, 2), "exit": round(fill, 2), "qty": q,
                                   "pnl": round(q * (fill - ep) - ch, 2), "return_pct": round((fill / ep - 1) * 100, 2), "holding_days": t + 1 - ei, "reason": "rotated out"})
            port_val = cash + sum(q * C[s][t] for s, (q, _, _) in pos.items())
            target = port_val / max(len(top), 1)
            for s in top:
                if s in pos:
                    continue
                fill = op[s].get(d1, C[s][t]) * (1 + slip)
                q = int(min(target, cash) / (fill * 1.003))
                if q > 0:
                    ch = p.costs.charges(q * fill, True)
                    cash -= q * fill + ch
                    costs_total += ch
                    turnover += q * fill
                    pos[s] = (q, fill, t + 1)
        val = cash + sum(q * (C[s][t] if not np.isnan(C[s][t]) else ep) for s, (q, ep, _) in pos.items())
        exposure += bool(pos)
        equity.append(val)
    for s, (q, ep, ei) in pos.items():
        trades.append({"symbol": s, "entry_date": dates[ei], "exit_date": dates[-1], "entry": round(ep, 2), "exit": round(float(C[s][-1]), 2), "qty": q,
                       "pnl": round(q * (C[s][-1] - ep), 2), "return_pct": round((C[s][-1] / ep - 1) * 100, 2), "holding_days": len(dates) - 1 - ei, "reason": "open at end (marked to market)"})
    res = _metrics(np.array(equity, float), dates, _bench(dates, p.benchmark), trades, exposure, turnover, p.capital)
    return _wrap(p, res, trades, costs_total, dates, survivorship=True)


def _wrap(p: Params, res: dict, trades: list, costs_total: float, dates: list[str], survivorship: bool = False) -> dict:
    lim = ["Simulated historical result; not live performance and not predictive of future returns.",
           "Fills at next session's open ± slippage; no partial fills or market impact modelled.",
           "Taxes on gains (STCG/LTCG) not modelled.", "Adjusted prices from an unofficial end-of-day source."]
    if survivorship:
        lim.append("Universe is TODAY's large/mid-cap list: delisted or demoted stocks are missing (survivorship bias inflates results).")
    return {"backtest_id": f"bt_{uuid.uuid4().hex[:10]}", "created_at": datetime.now(timezone.utc).isoformat(), "simulated": True,
            "params": {**{k: v for k, v in asdict(p).items() if k != "costs"}, "costs": asdict(p.costs)}, "strategy_description": STRATEGIES[p.strategy],
            "period": [dates[0], dates[-1]], "total_costs_inr": round(costs_total), "metrics": {k: v for k, v in res.items() if not k.endswith("_curve")},
            "equity_curve": res["equity_curve"], "drawdown_curve": res["drawdown_curve"], "benchmark_curve": res.get("benchmark_curve"),
            "trade_log": trades[-300:], "limitations": lim}


def _with(p: Params, **kw) -> Params:
    d = {k: v for k, v in asdict(p).items() if k != "costs"}
    d.update(kw)
    return Params(**d, costs=kw.pop("costs", None) or p.costs) if "costs" not in kw else Params(**{k: v for k, v in d.items() if k != "costs"}, costs=kw["costs"])


def robustness(p: Params, grid: dict[str, list], split: float = 0.6) -> dict:
    """Walk-forward optimisation: choose params on the first 60% (in-sample), report them on the last 40% (out-of-sample),
    plus the full sensitivity surface and cost sensitivity. Robust = stable neighbourhood, not the single best number."""
    base = store.history(p.symbol if p.strategy != "relative_strength_rotation" else "^NSEI")
    dates = [x["date"] for x in base if (not p.start or x["date"] >= p.start) and (not p.end or x["date"] <= p.end)]
    cut = dates[int(len(dates) * split)]
    keys = list(grid)
    surface = []
    for combo in itertools.product(*[grid[k] for k in keys]):
        kw = dict(zip(keys, combo))
        if p.strategy in ("sma_cross", "trend_following") and kw.get("fast", p.fast) >= kw.get("slow", p.slow):
            continue
        try:
            ins = run(_with(p, **kw, end=cut))["metrics"]
            oos = run(_with(p, **kw, start=cut))["metrics"]
        except ValueError:
            continue
        surface.append({"params": kw, "in_sample_sharpe": ins["sharpe"], "in_sample_cagr": ins["cagr_pct"],
                        "out_of_sample_sharpe": oos["sharpe"], "out_of_sample_cagr": oos["cagr_pct"], "oos_mdd": oos["max_drawdown_pct"]})
    if not surface:
        raise ValueError("no valid parameter combinations")
    best_is = max(surface, key=lambda s: s["in_sample_sharpe"] if s["in_sample_sharpe"] is not None else -9)
    oos_vals = [s["out_of_sample_sharpe"] for s in surface if s["out_of_sample_sharpe"] is not None]
    cost_sens = []
    for mult in (0.5, 1, 2, 3):
        cc = Costs(**{**asdict(p.costs), "slippage_bps": p.costs.slippage_bps * mult, "brokerage_pct": p.costs.brokerage_pct * mult})
        m = run(_with(p, **best_is["params"], costs=cc))["metrics"]
        cost_sens.append({"cost_multiplier": mult, "cagr_pct": m["cagr_pct"], "sharpe": m["sharpe"]})
    return {"split_date": cut, "surface": surface, "selected_in_sample": best_is,
            "selected_out_of_sample_sharpe": best_is["out_of_sample_sharpe"],
            "oos_sharpe_median_all_params": round(float(np.median(oos_vals)), 2) if oos_vals else None,
            "oos_sharpe_range": [round(float(min(oos_vals)), 2), round(float(max(oos_vals)), 2)] if oos_vals else None,
            "degradation": None if best_is["in_sample_sharpe"] is None or best_is["out_of_sample_sharpe"] is None else round(best_is["in_sample_sharpe"] - best_is["out_of_sample_sharpe"], 2),
            "cost_sensitivity": cost_sens,
            "reading": "Large in-sample → out-of-sample degradation or a wide spread across neighbouring parameters means the result is fragile."}
