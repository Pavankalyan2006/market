import type { Evidence } from './core';
import type { TechnicalReport } from './technical';
import type { FundamentalReport } from './fundamental';
import type { NewsReport } from './news';
import type { PredictionReport } from '../ml/model';

export type SignalType = 'Potential Buy' | 'Hold' | 'Reduce' | 'Exit' | 'No trade';

export interface Signal {
  type: SignalType; symbol: string; price: number;
  entryLow?: number; entryHigh?: number; targetLow?: number; targetHigh?: number; stop?: number;
  riskReward?: number; holding: string; confidence: number; composite: number;
  supporting: Evidence[]; against: Evidence[]; reasoning: string[];
  groupsAgreeing: number; groupsAvailable: number;
  createdAt: number; expiresAt: number; dataAsOf: number;
}

const TRADING_DAY = 86400_000;

export function signalAgent(args: { symbol: string; tech: TechnicalReport | null; fund: FundamentalReport | null; news: NewsReport | null; ml: PredictionReport | null; marketScore?: number; dataAsOf: number }): Signal {
  const { symbol, tech, fund, news, ml, marketScore, dataAsOf } = args;
  const price = tech?.price ?? ml?.price ?? 0;
  const groups: { name: string; score: number; weight: number }[] = [];
  if (tech) groups.push({ name: 'Technical', score: tech.score, weight: 0.4 });
  if (fund && fund.coverage >= 3) groups.push({ name: 'Fundamental', score: fund.score, weight: 0.25 });
  const mlH = ml?.horizons.find(h => h.key === '1w');
  if (mlH && mlH.hasSkill) groups.push({ name: 'ML model', score: (mlH.pUp - 0.5) * 4, weight: 0.2 });
  if (news?.evidence) groups.push({ name: 'News', score: news.evidence.score / 2, weight: 0.15 });

  const wsum = groups.reduce((s, g) => s + g.weight, 0) || 1;
  let composite = groups.reduce((s, g) => s + Math.max(-1, Math.min(1, g.score)) * g.weight, 0) / wsum;
  if (marketScore != null) composite += marketScore * 0.1; // weak market tilts everything down a little
  composite = Math.max(-1, Math.min(1, composite));

  const sign = Math.sign(composite);
  const agreeing = groups.filter(g => Math.sign(g.score) === sign && Math.abs(g.score) > 0.1).length;
  const allEv: Evidence[] = [...(tech?.evidence ?? []), ...(fund?.evidence ?? []), ...(news?.evidence ? [news.evidence] : [])];
  if (mlH) allEv.push({ label: `ML (${mlH.label})`, score: mlH.hasSkill ? (mlH.pUp > 0.55 ? 1 : mlH.pUp < 0.45 ? -1 : 0) : 0, detail: mlH.hasSkill ? `${(mlH.pUp * 100).toFixed(0)}% probability of a higher close; model beat baselines out-of-sample` : 'Model showed no out-of-sample edge for this stock — ignored' });
  const supporting = allEv.filter(e => Math.sign(e.score) === sign && e.score !== 0).sort((a, b) => Math.abs(b.score) - Math.abs(a.score));
  const against = allEv.filter(e => Math.sign(e.score) === -sign && e.score !== 0).sort((a, b) => Math.abs(b.score) - Math.abs(a.score));

  const reasoning: string[] = [];
  let type: SignalType;
  if (!tech || groups.length < 2) { type = 'No trade'; reasoning.push('Insufficient evidence: fewer than two independent analysis groups had usable data.'); }
  else if (agreeing < 2 && Math.abs(composite) >= 0.15) { type = 'No trade'; reasoning.push('Signals conflict: only one analysis group supports the direction. A signal is never issued on a single source.'); }
  else if (composite >= 0.35) type = 'Potential Buy';
  else if (composite >= 0.12) type = 'Hold';
  else if (composite <= -0.4) type = 'Exit';
  else if (composite <= -0.15) type = 'Reduce';
  else { type = tech ? 'Hold' : 'No trade'; reasoning.push('Evidence is balanced — no strong edge either way.'); }
  groups.forEach(g => reasoning.push(`${g.name}: ${g.score >= 0 ? '+' : ''}${g.score.toFixed(2)} (weight ${Math.round((g.weight / wsum) * 100)}%)`));
  if (marketScore != null) reasoning.push(`Market backdrop: ${marketScore >= 0 ? '+' : ''}${marketScore.toFixed(2)}`);

  // levels from ATR + support/resistance + ML ranges
  const atr = tech?.atr ?? price * 0.02;
  const s1 = tech?.supports[0]?.level, r1 = tech?.resistances[0]?.level;
  const m1 = ml?.horizons.find(h => h.key === '1m');
  let entryLow: number | undefined, entryHigh: number | undefined, targetLow: number | undefined, targetHigh: number | undefined, stop: number | undefined;
  if (type === 'Potential Buy' || type === 'Hold') {
    entryHigh = price; entryLow = Math.max(s1 ?? 0, price - 0.75 * atr);
    stop = Math.min(price - 2 * atr, s1 != null ? s1 - 0.5 * atr : Infinity);
    targetLow = r1 && r1 > price + atr ? r1 : price + 2 * atr;
    targetHigh = Math.max(targetLow, m1?.bull ?? price + 3.5 * atr);
  } else if (type === 'Reduce' || type === 'Exit') {
    entryLow = price; entryHigh = Math.min(r1 ?? Infinity, price + 0.75 * atr);
    stop = Math.max(price + 2 * atr, r1 != null ? r1 + 0.5 * atr : -Infinity); // invalidation: price reclaims this level
    targetHigh = s1 && s1 < price - atr ? s1 : price - 2 * atr;
    targetLow = Math.min(targetHigh, m1?.bear ?? price - 3.5 * atr);
  }
  let riskReward: number | undefined;
  if (stop != null && targetLow != null && entryHigh != null && entryLow != null) {
    const entry = (entryLow + entryHigh) / 2;
    const risk = Math.abs(entry - stop), reward = Math.abs(((targetLow + (targetHigh ?? targetLow)) / 2) - entry);
    riskReward = risk ? reward / risk : undefined;
  }
  if (type === 'Potential Buy' && riskReward != null && riskReward < 1.2) { type = 'Hold'; reasoning.push(`Downgraded to Hold: risk/reward ${riskReward.toFixed(1)} is below 1.2.`); }

  const coverage = groups.length / 4;
  const confidence = type === 'No trade' ? 0 : Math.round(Math.min(85, Math.abs(composite) * 100 * (0.5 + 0.5 * coverage) * (0.6 + 0.4 * Math.min(1, agreeing / 3)) + 20));
  const days = type === 'Potential Buy' ? 7 : 5;
  return {
    type, symbol, price, entryLow, entryHigh, targetLow, targetHigh, stop: isFinite(stop ?? NaN) ? stop : undefined, riskReward,
    holding: type === 'Potential Buy' || type === 'Hold' ? '2–6 weeks (swing)' : type === 'No trade' ? '—' : 'Review within 1–2 weeks',
    confidence, composite, supporting: supporting.slice(0, 6), against: against.slice(0, 6), reasoning,
    groupsAgreeing: agreeing, groupsAvailable: groups.length,
    createdAt: Date.now(), expiresAt: Date.now() + days * TRADING_DAY, dataAsOf,
  };
}
