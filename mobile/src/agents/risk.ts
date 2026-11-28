import type { Candle } from '../data/types';

export interface RiskReport {
  annualVol: number; maxDrawdown1y: number; var95_1d: number; beta?: number; correlation?: number;
  worstDay: number; bestDay: number; level: 'Low' | 'Moderate' | 'High' | 'Very high'; notes: string[];
}

const rets = (c: number[]) => c.slice(1).map((x, i) => x / c[i] - 1);
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const sd = (a: number[]) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length || 1)); };

export function maxDrawdown(values: number[]) {
  let peak = values[0] ?? 0, mdd = 0;
  for (const v of values) { peak = Math.max(peak, v); if (peak > 0) mdd = Math.min(mdd, v / peak - 1); }
  return mdd;
}

/** Align two daily series by date and compute beta/correlation of daily returns. */
export function betaVs(stock: Candle[], index: Candle[]) {
  const key = (t: number) => new Date(t + 330 * 60_000).toISOString().slice(0, 10);
  const im = new Map(index.map(x => [key(x.t), x.c]));
  const pairs: [number, number][] = [];
  for (const x of stock) { const v = im.get(key(x.t)); if (v != null) pairs.push([x.c, v]); }
  if (pairs.length < 60) return {};
  const rs = rets(pairs.map(p => p[0])), ri = rets(pairs.map(p => p[1]));
  const ms = mean(rs), mi = mean(ri);
  let cov = 0, vi = 0, vs = 0;
  rs.forEach((r, i) => { cov += (r - ms) * (ri[i] - mi); vi += (ri[i] - mi) ** 2; vs += (r - ms) ** 2; });
  return { beta: vi ? cov / vi : undefined, correlation: vi && vs ? cov / Math.sqrt(vi * vs) : undefined };
}

export function riskAgent(cs: Candle[], index?: Candle[]): RiskReport {
  const c = cs.map(x => x.c), r = rets(c).slice(-252);
  const annualVol = sd(r) * Math.sqrt(252);
  const sorted = [...r].sort((a, b) => a - b);
  const var95 = sorted[Math.floor(sorted.length * 0.05)] ?? 0;
  const mdd = maxDrawdown(c.slice(-252));
  const b = index ? betaVs(cs.slice(-260), index.slice(-260)) : {};
  const level: RiskReport['level'] = annualVol > 0.5 ? 'Very high' : annualVol > 0.35 ? 'High' : annualVol > 0.2 ? 'Moderate' : 'Low';
  const notes: string[] = [];
  if (mdd < -0.3) notes.push(`Fell ${(mdd * -100).toFixed(0)}% from a peak within the last year`);
  if (b.beta != null && b.beta > 1.3) notes.push(`High beta (${b.beta.toFixed(2)}): tends to amplify NIFTY moves`);
  return { annualVol, maxDrawdown1y: mdd, var95_1d: var95, beta: b.beta, correlation: b.correlation, worstDay: sorted[0] ?? 0, bestDay: sorted[sorted.length - 1] ?? 0, level, notes };
}

/** Position-sizing scenario: never risk more than `riskPct` of capital between entry and stop. */
export function positionSize(capital: number, riskPct: number, entry: number, stop: number) {
  const perShare = Math.abs(entry - stop);
  if (!perShare || !capital) return { qty: 0, amount: 0, maxLoss: 0, pctOfCapital: 0 };
  const qty = Math.floor((capital * riskPct) / perShare);
  const amount = qty * entry;
  const capped = amount > capital * 0.2 ? Math.floor((capital * 0.2) / entry) : qty; // also cap any single position at 20% of capital
  return { qty: capped, amount: capped * entry, maxLoss: capped * perShare, pctOfCapital: (capped * entry) / capital };
}
