/**
 * Long-only daily backtester. A signal computed on day i's close is executed at day i+1's OPEN (no look-ahead).
 * Stop-loss / target checked intraday against the next bars' low/high (stop assumed hit first if both touch).
 * Costs: per-side % (brokerage+STT+charges) and slippage % on every fill. Results are SIMULATED, not live performance.
 */
import type { Candle } from '../data/types';
import { computeAll, at } from '../analytics/indicators';
import { technicalAgent } from '../agents/technical';
import { maxDrawdown } from '../agents/risk';

export type StrategyId = 'sma_cross' | 'rsi_revert' | 'macd_cross' | 'breakout' | 'mm_score';
export const STRATEGIES: { id: StrategyId; name: string; desc: string }[] = [
  { id: 'sma_cross', name: 'Moving-average crossover', desc: 'Buy when the fast SMA crosses above the slow SMA; sell on the cross below.' },
  { id: 'rsi_revert', name: 'RSI mean reversion', desc: 'Buy when RSI(14) drops below the entry level; sell when it recovers above the exit level.' },
  { id: 'macd_cross', name: 'MACD crossover', desc: 'Buy on MACD crossing above its signal line, sell on the cross below — only above the 200-day average.' },
  { id: 'breakout', name: '55-day breakout', desc: 'Buy on a close above the prior 55-session high; sell on a close below the 20-session low.' },
  { id: 'mm_score', name: 'MarketMind technical score', desc: "Buy when the technical agent's score turns strongly positive; sell when it turns negative." },
];

export interface BacktestParams {
  strategy: StrategyId; capital: number; costPct: number; slippagePct: number; stopPct?: number; targetPct?: number;
  fast: number; slow: number; rsiEntry: number; rsiExit: number; startTs?: number; endTs?: number;
}
export const DEFAULT_PARAMS: BacktestParams = { strategy: 'sma_cross', capital: 100000, costPct: 0.12, slippagePct: 0.05, fast: 20, slow: 50, rsiEntry: 30, rsiExit: 55 };

export interface Trade { entryT: number; exitT: number; entry: number; exit: number; qty: number; pnl: number; retPct: number; reason: string }
export interface BacktestResult {
  trades: Trade[]; equity: { t: number; v: number }[]; buyHold: { t: number; v: number }[];
  totalReturn: number; cagr: number; winRate: number; maxDD: number; sharpe: number; profitFactor: number;
  avgWin: number; avgLoss: number; exposure: number; buyHoldReturn: number; totalCosts: number; years: number;
}

export function runBacktest(all: Candle[], p: BacktestParams): BacktestResult {
  const I = computeAll(all);
  const startIdx = Math.max(1, p.startTs ? all.findIndex(c => c.t >= (p.startTs as number)) : 200);
  const endIdx = p.endTs ? Math.max(startIdx + 1, all.findLastIndex(c => c.t <= (p.endTs as number))) : all.length - 1;
  const want = (i: number, holding: boolean): boolean | null => {
    const c = I.c[i];
    switch (p.strategy) {
      case 'sma_cross': {
        const fa = sma(I.c, p.fast, i), sa = sma(I.c, p.slow, i), fp = sma(I.c, p.fast, i - 1), sp = sma(I.c, p.slow, i - 1);
        if (fa == null || sa == null || fp == null || sp == null) return null;
        if (!holding && fp <= sp && fa > sa) return true; if (holding && fp >= sp && fa < sa) return false; return null;
      }
      case 'rsi_revert': { const r = at(I.rsi, i); if (r == null) return null; if (!holding && r < p.rsiEntry) return true; if (holding && r > p.rsiExit) return false; return null; }
      case 'macd_cross': {
        const h = at(I.macd.hist, i), hp = at(I.macd.hist, i - 1), s200 = at(I.sma200, i);
        if (h == null || hp == null) return null;
        if (!holding && hp <= 0 && h > 0 && (s200 == null || c > s200)) return true; if (holding && hp >= 0 && h < 0) return false; return null;
      }
      case 'breakout': {
        if (i < 56) return null;
        const hi = Math.max(...all.slice(i - 55, i).map(x => x.h)), lo = Math.min(...all.slice(i - 20, i).map(x => x.l));
        if (!holding && c > hi) return true; if (holding && c < lo) return false; return null;
      }
      case 'mm_score': {
        if (i < 210 || i % 1 !== 0) return null;
        const s = technicalAgent(all.slice(Math.max(0, i - 260), i + 1)).score;
        if (!holding && s >= 0.4) return true; if (holding && s <= -0.1) return false; return null;
      }
    }
  };

  let cash = p.capital, qty = 0, entry = 0, entryT = 0, costs = 0, bars = 0;
  const trades: Trade[] = [], equity: { t: number; v: number }[] = [];
  const cost = (v: number) => (v * p.costPct) / 100;
  const slip = (px: number, buy: boolean) => px * (1 + ((buy ? 1 : -1) * p.slippagePct) / 100);
  const sell = (i: number, px: number, reason: string) => {
    const fill = slip(px, false), gross = fill * qty, c = cost(gross);
    cash += gross - c; costs += c;
    const pnl = (fill - entry) * qty - c - cost(entry * qty);
    trades.push({ entryT, exitT: all[i].t, entry, exit: fill, qty, pnl, retPct: (fill / entry - 1) * 100, reason });
    qty = 0;
  };
  let pendingBuy = false, pendingSell = false;
  for (let i = startIdx; i <= endIdx; i++) {
    const bar = all[i];
    // execute yesterday's decisions at today's open
    if (pendingSell && qty) { sell(i, bar.o, 'Signal'); }
    if (pendingBuy && !qty) {
      const fill = slip(bar.o, true);
      const q = Math.floor((cash / (1 + p.costPct / 100)) / fill);
      if (q > 0) { const c = cost(fill * q); cash -= fill * q + c; costs += c; qty = q; entry = fill; entryT = bar.t; }
    }
    pendingBuy = pendingSell = false;
    // intraday stop / target
    if (qty) {
      bars++;
      const stop = p.stopPct ? entry * (1 - p.stopPct / 100) : undefined, tgt = p.targetPct ? entry * (1 + p.targetPct / 100) : undefined;
      if (stop && bar.l <= stop) sell(i, Math.min(bar.o, stop), 'Stop-loss');
      else if (tgt && bar.h >= tgt) sell(i, Math.max(bar.o, tgt), 'Target');
    }
    const w = want(i, qty > 0);
    if (w === true && !qty) pendingBuy = true; else if (w === false && qty) pendingSell = true;
    equity.push({ t: bar.t, v: cash + qty * bar.c });
  }
  if (qty) sell(endIdx, all[endIdx].c, 'End of test');
  if (equity.length) equity[equity.length - 1].v = cash;

  const first = all[startIdx]?.c ?? 1;
  const buyHold = equity.map((e, k) => ({ t: e.t, v: (p.capital * all[startIdx + k].c) / first }));
  const years = Math.max(1 / 252, (equity.length || 1) / 252);
  const finalV = equity[equity.length - 1]?.v ?? p.capital;
  const rets = equity.slice(1).map((e, k) => e.v / equity[k].v - 1);
  const mean = rets.reduce((s, x) => s + x, 0) / (rets.length || 1);
  const sd = Math.sqrt(rets.reduce((s, x) => s + (x - mean) ** 2, 0) / (rets.length || 1));
  const wins = trades.filter(t => t.pnl > 0), losses = trades.filter(t => t.pnl <= 0);
  const gw = wins.reduce((s, t) => s + t.pnl, 0), gl = -losses.reduce((s, t) => s + t.pnl, 0);
  return {
    trades, equity, buyHold,
    totalReturn: (finalV / p.capital - 1) * 100, cagr: (Math.pow(finalV / p.capital, 1 / years) - 1) * 100,
    winRate: trades.length ? (wins.length / trades.length) * 100 : 0, maxDD: maxDrawdown(equity.map(e => e.v)) * 100,
    sharpe: sd ? ((mean - 0.065 / 252) / sd) * Math.sqrt(252) : 0, // vs ~6.5% risk-free (approx. Indian T-bill)
    profitFactor: gl ? gw / gl : wins.length ? Infinity : 0,
    avgWin: wins.length ? gw / wins.length : 0, avgLoss: losses.length ? -gl / losses.length : 0,
    exposure: equity.length ? (bars / equity.length) * 100 : 0,
    buyHoldReturn: ((buyHold[buyHold.length - 1]?.v ?? p.capital) / p.capital - 1) * 100, totalCosts: costs, years,
  };
}

function sma(c: number[], n: number, i: number) {
  if (i - n + 1 < 0) return null;
  let s = 0; for (let k = i - n + 1; k <= i; k++) s += c[k]; return s / n;
}
