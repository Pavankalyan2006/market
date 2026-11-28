import type { Candle } from '../data/types';
import { computeAll, at, last, supportResistance, volumeProfile } from '../analytics/indicators';
import type { Evidence } from './core';
import { normScore } from './core';

export interface TechnicalReport {
  price: number; trend: 'Uptrend' | 'Downtrend' | 'Sideways'; trendStrength: 'Strong' | 'Moderate' | 'Weak';
  rsi?: number; macd?: number; macdSignal?: number; adx?: number; atr?: number; atrPct?: number;
  sma20?: number; sma50?: number; sma200?: number; ema21?: number; vwap?: number; bbUpper?: number; bbLower?: number;
  volRatio?: number; supports: { level: number; touches: number }[]; resistances: { level: number; touches: number }[];
  poc?: number; breakout?: string; breakdown?: string; momentum: string;
  evidence: Evidence[]; score: number; // -1..1
}

export function technicalAgent(cs: Candle[]): TechnicalReport {
  if (cs.length < 60) throw new Error('Need at least 60 sessions of history for technical analysis');
  const I = computeAll(cs);
  const i = cs.length - 1, c = I.c[i];
  const s20 = at(I.sma20, i), s50 = at(I.sma50, i), s200 = at(I.sma200, i);
  const r = at(I.rsi, i), mh = at(I.macd.hist, i), mhp = at(I.macd.hist, i - 1);
  const ad = at(I.adx.adx, i), pdi = at(I.adx.plusDI, i), mdi = at(I.adx.minusDI, i);
  const a = at(I.atr, i), v20 = at(I.vol20, i), u = at(I.bb.upper, i), l = at(I.bb.lower, i);
  const volRatio = v20 ? I.v[i] / v20 : undefined;
  const { supports, resistances } = supportResistance(cs);
  const ev: Evidence[] = [];

  // Trend
  let trend: TechnicalReport['trend'] = 'Sideways';
  if (s50 != null && s200 != null) {
    if (s50 > s200 && c > s50) trend = 'Uptrend'; else if (s50 < s200 && c < s50) trend = 'Downtrend';
    ev.push({ label: 'Long-term trend', score: s50 > s200 ? (c > s50 ? 2 : 1) : (c < s50 ? -2 : -1), detail: `50-day avg ${s50 > s200 ? 'above' : 'below'} 200-day avg; price ${c > s50 ? 'above' : 'below'} 50-day avg` });
  } else if (s50 != null) {
    trend = c > s50 ? 'Uptrend' : 'Downtrend';
    ev.push({ label: 'Trend', score: c > s50 ? 1 : -1, detail: `Price ${c > s50 ? 'above' : 'below'} 50-day average (200-day not yet available)` });
  }
  const trendStrength: TechnicalReport['trendStrength'] = ad == null ? 'Weak' : ad > 30 ? 'Strong' : ad > 20 ? 'Moderate' : 'Weak';
  if (ad != null && pdi != null && mdi != null) ev.push({ label: 'ADX trend strength', score: ad > 20 ? (pdi > mdi ? 1 : -1) : 0, detail: `ADX ${ad.toFixed(0)} (${trendStrength.toLowerCase()}), +DI ${pdi.toFixed(0)} vs −DI ${mdi.toFixed(0)}` });
  if (s20 != null) { const d = (c / s20 - 1) * 100; ev.push({ label: 'Short-term trend', score: d > 2 ? 1 : d < -2 ? -1 : 0, detail: `${d >= 0 ? '+' : ''}${d.toFixed(1)}% vs 20-day average` }); }

  // Momentum
  if (r != null) ev.push({ label: 'RSI (14)', score: r < 30 ? 1 : r > 75 ? -2 : r > 68 ? -1 : r >= 50 ? 1 : 0, detail: r < 30 ? `${r.toFixed(0)} — oversold` : r > 70 ? `${r.toFixed(0)} — overbought, pullback risk` : `${r.toFixed(0)} — ${r >= 50 ? 'bullish zone' : 'neutral/weak zone'}` });
  if (mh != null && mhp != null) {
    const fresh = mh > 0 && mhp <= 0 ? 'fresh bullish crossover' : mh < 0 && mhp >= 0 ? 'fresh bearish crossover' : mh > 0 ? 'above signal line' : 'below signal line';
    ev.push({ label: 'MACD', score: mh > 0 && mhp <= 0 ? 2 : mh < 0 && mhp >= 0 ? -2 : mh > 0 ? 1 : -1, detail: `MACD ${fresh}` });
  }
  const m20 = i >= 20 ? (c / I.c[i - 20] - 1) * 100 : 0;
  const momentum = `${m20 >= 0 ? '+' : ''}${m20.toFixed(1)}% over 20 sessions`;

  // Volatility bands
  if (u != null && l != null) { const pb = (c - l) / ((u - l) || 1); ev.push({ label: 'Bollinger bands', score: pb > 1 ? -1 : pb < 0 ? 1 : 0, detail: pb > 1 ? 'Closed above upper band (stretched)' : pb < 0 ? 'Closed below lower band (stretched down)' : `Inside bands (%B ${(pb * 100).toFixed(0)})` }); }

  // Volume
  if (volRatio != null) {
    const up = c >= I.c[i - 1];
    ev.push({ label: 'Volume', score: volRatio > 1.5 ? (up ? 1 : -1) : 0, detail: `${volRatio.toFixed(1)}× 20-day average${volRatio > 1.5 ? ` on an ${up ? 'up' : 'down'} day` : ''}` });
  }

  // Breakout / breakdown vs 55-session range and S/R
  const look = cs.slice(-56, -1);
  const hi55 = Math.max(...look.map(x => x.h)), lo55 = Math.min(...look.map(x => x.l));
  let breakout: string | undefined, breakdown: string | undefined;
  if (c > hi55) { breakout = `Closed above 55-session high (${hi55.toFixed(2)})${volRatio && volRatio > 1.3 ? ' with strong volume' : ''}`; ev.push({ label: 'Breakout', score: volRatio && volRatio > 1.3 ? 2 : 1, detail: breakout }); }
  if (c < lo55) { breakdown = `Closed below 55-session low (${lo55.toFixed(2)})`; ev.push({ label: 'Breakdown', score: -2, detail: breakdown }); }

  const vp = volumeProfile(cs.slice(-120));
  return {
    price: c, trend, trendStrength, rsi: r, macd: at(I.macd.line, i), macdSignal: at(I.macd.signal, i), adx: ad, atr: a, atrPct: a ? (a / c) * 100 : undefined,
    sma20: s20, sma50: s50, sma200: s200, ema21: at(I.ema21, i), vwap: last(I.vwap), bbUpper: u, bbLower: l, volRatio, supports, resistances, poc: vp.poc,
    breakout, breakdown, momentum, evidence: ev, score: normScore(ev),
  };
}
