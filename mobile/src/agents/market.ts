import { market } from '../data';
import type { ChartData, Quote } from '../data/types';
import { INDICES, UNIVERSE, universeBySymbol } from '../data/universe';
import { newsAgent, type NewsReport } from './news';
import { technicalAgent, type TechnicalReport } from './technical';
import { runAgent } from './core';

/** Small TTL cache so screens and agents share fetches and we don't hammer the provider. */
const cache = new Map<string, { at: number; v: unknown }>();
export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const v = await fn(); cache.set(key, { at: Date.now(), v }); return v;
}
export const clearCache = () => cache.clear();

export const getQuotes = (syms: string[]) => cached(`q:${syms.join(',')}`, 60_000, () => market().quotes(syms));
export const getChart = (sym: string, range: Parameters<ReturnType<typeof market>['chart']>[1]) =>
  cached(`c:${sym}:${JSON.stringify(range)}`, typeof range === 'string' && (range === '1D' || range === '1W') ? 60_000 : 15 * 60_000, () => market().chart(sym, range));
/** 5 years of daily candles — the base dataset for indicators, ML and risk. */
export const getDaily = (sym: string): Promise<ChartData> => getChart(sym, { range: '5y', interval: '1d' });
export const getNews = (q: string, n = 12) => cached(`n:${q}:${n}`, 10 * 60_000, () => market().news(q, n));
export const getFundamentals = (sym: string) => cached(`f:${sym}`, 6 * 3600_000, () => market().fundamentals(sym));

export interface SectorPerf { sector: string; avgChange: number; advancers: number; decliners: number; count: number }
export interface MarketSnapshot {
  indices: Quote[]; universe: Quote[]; gainers: Quote[]; losers: Quote[]; active: Quote[];
  breadth: { adv: number; dec: number; unch: number }; sectors: SectorPerf[];
  vix?: number; sentimentScore: number; sentimentLabel: string; sentimentReasons: string[];
  upcoming: { symbol: string; name: string; date: number }[];
  asOf: number;
}

export async function marketSnapshot(): Promise<MarketSnapshot> {
  const [indices, universe] = await Promise.all([getQuotes(INDICES.map(i => i.symbol)), getQuotes(UNIVERSE.map(u => u.symbol))]);
  const named = indices.map(q => ({ ...q, name: INDICES.find(i => i.symbol === q.symbol)?.name ?? q.name }));
  const valid = universe.filter(q => q.price > 0);
  const byChg = [...valid].sort((a, b) => b.changePct - a.changePct);
  const adv = valid.filter(q => q.changePct > 0.05).length, dec = valid.filter(q => q.changePct < -0.05).length;
  const sectorsMap = new Map<string, SectorPerf>();
  for (const q of valid) {
    const s = universeBySymbol[q.symbol]?.sector ?? 'Other';
    const e = sectorsMap.get(s) ?? { sector: s, avgChange: 0, advancers: 0, decliners: 0, count: 0 };
    e.avgChange += q.changePct; e.count++; if (q.changePct > 0) e.advancers++; else if (q.changePct < 0) e.decliners++;
    sectorsMap.set(s, e);
  }
  const sectors = [...sectorsMap.values()].map(s => ({ ...s, avgChange: s.avgChange / s.count })).sort((a, b) => b.avgChange - a.avgChange);
  const vix = named.find(q => q.symbol === '^INDIAVIX')?.price;
  const nifty = named.find(q => q.symbol === '^NSEI');

  // Sentiment: breadth + index move + VIX level. Transparent, rule-based.
  const reasons: string[] = [];
  const breadthScore = valid.length ? (adv - dec) / valid.length : 0;
  reasons.push(`Breadth: ${adv} advancing vs ${dec} declining in the ${valid.length}-stock universe`);
  let score = breadthScore * 0.6;
  if (nifty) { score += Math.max(-1, Math.min(1, nifty.changePct / 1.5)) * 0.25; reasons.push(`NIFTY 50 ${nifty.changePct >= 0 ? '+' : ''}${nifty.changePct.toFixed(2)}% on the session`); }
  if (vix != null) { const v = vix > 20 ? -0.15 : vix < 13 ? 0.1 : 0; score += v; reasons.push(`India VIX ${vix.toFixed(1)} (${vix > 20 ? 'elevated fear' : vix < 13 ? 'calm' : 'normal'})`); }
  score = Math.max(-1, Math.min(1, score));
  const label = score > 0.35 ? 'Bullish' : score > 0.1 ? 'Mildly bullish' : score < -0.35 ? 'Bearish' : score < -0.1 ? 'Mildly bearish' : 'Neutral';

  const upcoming = valid.filter(q => q.earningsDate && q.earningsDate > Date.now() - 86400_000 && q.earningsDate < Date.now() + 21 * 86400_000)
    .map(q => ({ symbol: q.symbol, name: universeBySymbol[q.symbol]?.name ?? q.name, date: q.earningsDate as number })).sort((a, b) => a.date - b.date).slice(0, 10);

  return {
    indices: named, universe: valid, gainers: byChg.slice(0, 5), losers: byChg.slice(-5).reverse(),
    active: [...valid].filter(q => q.volume).sort((a, b) => (b.volume ?? 0) * b.price - (a.volume ?? 0) * a.price).slice(0, 5),
    breadth: { adv, dec, unch: valid.length - adv - dec }, sectors, vix, sentimentScore: score, sentimentLabel: label, sentimentReasons: reasons, upcoming,
    asOf: Math.max(0, ...valid.map(q => q.asOf)),
  };
}

export async function marketNews(): Promise<NewsReport> {
  const [a, b] = await Promise.all([getNews('NIFTY Sensex Indian stock market', 12).catch(() => []), getNews('NSE India shares', 8).catch(() => [])]);
  const seen = new Set<string>();
  const all = [...a, ...b].filter(n => (seen.has(n.title) ? false : (seen.add(n.title), true))).sort((x, y) => y.time - x.time);
  return newsAgent(all, 7);
}

export interface Opportunity { symbol: string; name: string; sector: string; price: number; changePct: number; tech: TechnicalReport; rankScore: number; tags: string[] }

/** Opportunity Discovery Agent: scans the universe with the technical agent and ranks by transparent criteria. */
export async function scanOpportunities(onProgress?: (done: number, total: number) => void, symbols = UNIVERSE.map(u => u.symbol)) {
  const out: Opportunity[] = [];
  let done = 0;
  const queue = [...symbols];
  const worker = async () => {
    while (queue.length) {
      const s = queue.shift() as string;
      const r = await runAgent('opportunity', s, async () => {
        const ch = await getChart(s, { range: '1y', interval: '1d' });
        const tech = technicalAgent(ch.candles);
        const tags: string[] = [];
        if (tech.breakout) tags.push('Breakout');
        if (tech.breakdown) tags.push('Breakdown');
        if ((tech.volRatio ?? 0) > 1.8) tags.push('Volume surge');
        if (tech.trend === 'Uptrend' && tech.trendStrength !== 'Weak') tags.push('Strong uptrend');
        if ((tech.rsi ?? 50) < 32) tags.push('Oversold');
        if ((tech.rsi ?? 50) > 72) tags.push('Overbought');
        const c = ch.candles, last = c[c.length - 1], prev = c[c.length - 2];
        return { symbol: s, name: universeBySymbol[s]?.name ?? s, sector: universeBySymbol[s]?.sector ?? '—', price: last.c, changePct: prev ? (last.c / prev.c - 1) * 100 : 0, tech, rankScore: tech.score + (tech.breakout ? 0.2 : 0) + ((tech.volRatio ?? 1) > 1.5 ? 0.05 : 0), tags };
      });
      if (r.ok && r.data) out.push(r.data);
      onProgress?.(++done, symbols.length);
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  return out.sort((a, b) => b.rankScore - a.rankScore);
}
