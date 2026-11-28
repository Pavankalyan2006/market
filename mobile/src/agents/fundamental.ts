import type { Fundamentals, Quote } from '../data/types';
import type { Evidence } from './core';
import { normScore } from './core';

export interface FundamentalReport {
  evidence: Evidence[]; score: number; strength: 'Strong' | 'Average' | 'Weak' | 'Unknown';
  valuation: 'Undervalued' | 'Fairly valued' | 'Overvalued' | 'Unknown'; valuationNote: string;
  growthTrend?: string; deterioration: string[]; coverage: number; // how many metrics were available
}

const pc = (x: number) => `${(x * 100).toFixed(1)}%`;

export function fundamentalAgent(f: Fundamentals | null, q?: Quote): FundamentalReport {
  const ev: Evidence[] = [];
  const det: string[] = [];
  if (!f) return { evidence: [], score: 0, strength: 'Unknown', valuation: 'Unknown', valuationNote: 'Fundamental data unavailable from the current provider right now.', deterioration: [], coverage: 0 };
  const financial = /bank|financial|insurance|credit/i.test(`${f.sector} ${f.industry}`);

  if (f.revenueGrowth != null) ev.push({ label: 'Revenue growth (YoY)', score: f.revenueGrowth > 0.15 ? 2 : f.revenueGrowth > 0.05 ? 1 : f.revenueGrowth < -0.05 ? -2 : f.revenueGrowth < 0 ? -1 : 0, detail: pc(f.revenueGrowth) });
  if (f.earningsGrowth != null) ev.push({ label: 'Earnings growth (YoY)', score: f.earningsGrowth > 0.2 ? 2 : f.earningsGrowth > 0.05 ? 1 : f.earningsGrowth < -0.1 ? -2 : f.earningsGrowth < 0 ? -1 : 0, detail: pc(f.earningsGrowth) });
  if (f.roe != null) ev.push({ label: 'Return on equity', score: f.roe > 0.18 ? 2 : f.roe > 0.12 ? 1 : f.roe < 0.05 ? -1 : 0, detail: pc(f.roe) });
  if (f.operatingMargin != null && !financial) ev.push({ label: 'Operating margin', score: f.operatingMargin > 0.2 ? 1 : f.operatingMargin < 0.05 ? -1 : 0, detail: pc(f.operatingMargin) });
  if (f.profitMargin != null) ev.push({ label: 'Net profit margin', score: f.profitMargin > 0.15 ? 1 : f.profitMargin < 0 ? -2 : f.profitMargin < 0.03 ? -1 : 0, detail: pc(f.profitMargin) });
  if (f.debtToEquity != null && !financial) ev.push({ label: 'Debt / equity', score: f.debtToEquity < 30 ? 1 : f.debtToEquity > 150 ? -2 : f.debtToEquity > 80 ? -1 : 0, detail: `${(f.debtToEquity / 100).toFixed(2)}×` });
  if (f.freeCashflow != null && !financial) ev.push({ label: 'Free cash flow', score: f.freeCashflow > 0 ? 1 : -1, detail: f.freeCashflow > 0 ? 'Positive' : 'Negative' });

  // quarterly trend
  let growthTrend: string | undefined;
  const qs = (f.quarterly ?? []).filter(x => x.revenue != null).slice(0, 4);
  if (qs.length >= 2) {
    const [a, b] = qs; // newest first
    if (a.netIncome != null && b.netIncome != null && b.netIncome > 0) {
      const chg = a.netIncome / b.netIncome - 1;
      growthTrend = `Latest quarter net profit ${chg >= 0 ? 'up' : 'down'} ${Math.abs(chg * 100).toFixed(0)}% vs previous quarter`;
      if (chg < -0.25) det.push('Net profit fell more than 25% quarter-on-quarter');
    }
  }
  if (f.profitMargin != null && f.profitMargin < 0) det.push('Company is loss-making on a trailing basis');
  if (f.earningsGrowth != null && f.earningsGrowth < -0.2) det.push('Earnings down more than 20% year-on-year');

  // valuation: PE relative to growth (PEG-style) + analyst target gap
  let valuation: FundamentalReport['valuation'] = 'Unknown', valuationNote = 'Not enough data to judge valuation.';
  const pe = f.pe ?? q?.pe;
  if (pe != null && pe > 0) {
    const g = Math.max(0.01, (f.earningsGrowth ?? f.revenueGrowth ?? 0.1)) * 100;
    const peg = pe / g;
    valuation = peg < 1 ? 'Undervalued' : peg > 2.5 ? 'Overvalued' : 'Fairly valued';
    valuationNote = `P/E ${pe.toFixed(1)} vs growth ${g.toFixed(0)}% → PEG ≈ ${peg.toFixed(2)}`;
    ev.push({ label: 'Valuation (PEG)', score: peg < 1 ? 1 : peg > 2.5 ? -1 : 0, detail: valuationNote });
  } else if (pe != null && pe <= 0) { valuation = 'Unknown'; valuationNote = 'Negative earnings — P/E not meaningful.'; }
  if (f.targetMean && q?.price) {
    const gap = f.targetMean / q.price - 1;
    ev.push({ label: 'Analyst consensus target', score: gap > 0.15 ? 1 : gap < -0.05 ? -1 : 0, detail: `${gap >= 0 ? '+' : ''}${(gap * 100).toFixed(0)}% vs price (${f.analystCount ?? '?'} analysts, third-party estimates)` });
  }
  const score = normScore(ev);
  const strength: FundamentalReport['strength'] = ev.length < 3 ? 'Unknown' : score > 0.3 ? 'Strong' : score < -0.15 ? 'Weak' : 'Average';
  return { evidence: ev, score, strength, valuation, valuationNote, growthTrend, deterioration: det, coverage: ev.length };
}
