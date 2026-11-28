import type { NewsItem } from '../data/types';
import type { Evidence } from './core';

const POS = ['beat', 'beats', 'surge', 'surges', 'soar', 'soars', 'jump', 'jumps', 'rally', 'rallies', 'gain', 'gains', 'record', 'upgrade', 'upgraded', 'outperform', 'strong', 'growth', 'profit', 'rises', 'rise', 'bullish', 'raises', 'expands', 'wins', 'win', 'approval', 'approves', 'partnership', 'boost', 'higher', 'order', 'orders', 'buyback', 'dividend', 'acquires', 'robust'];
const NEG = ['miss', 'misses', 'fall', 'falls', 'plunge', 'plunges', 'drop', 'drops', 'slump', 'loss', 'losses', 'downgrade', 'downgraded', 'weak', 'cut', 'cuts', 'lawsuit', 'probe', 'fraud', 'decline', 'declines', 'bearish', 'layoffs', 'warning', 'lower', 'crash', 'penalty', 'fine', 'slides', 'tumbles', 'recall', 'raid', 'default', 'resigns', 'sebi', 'pledge', 'selloff'];
const CATALYST: [RegExp, string][] = [
  [/\b(q[1-4]|quarter|results?|earnings|profit|revenue)\b/i, 'Earnings'],
  [/\b(dividend|bonus|split|buyback|rights issue)\b/i, 'Corporate action'],
  [/\b(order|contract|deal|acquisition|acquire|merger|stake)\b/i, 'Deal / order'],
  [/\b(sebi|rbi|regulator|probe|penalty|court|tax|ban)\b/i, 'Regulatory'],
  [/\b(ceo|md|chairman|resign|appoint|management)\b/i, 'Management'],
  [/\b(upgrade|downgrade|target|rating|brokerage|analyst)\b/i, 'Analyst view'],
];
const RUMOUR = /\b(reportedly|sources said|sources say|rumou?r|likely to|may|could|speculat|unconfirmed|buzz)\b/i;

export interface ScoredNews extends NewsItem { tone: number; catalyst?: string; unverified: boolean }
export interface NewsReport { items: ScoredNews[]; evidence: Evidence | null; positive: number; negative: number; catalysts: string[] }

export function scoreHeadline(t: string) {
  const w = t.toLowerCase().split(/[^a-z0-9]+/);
  let s = 0; for (const x of w) { if (POS.includes(x)) s++; if (NEG.includes(x)) s--; }
  return s;
}

export function newsAgent(items: NewsItem[], maxAgeDays = 30): NewsReport {
  const cutoff = Date.now() - maxAgeDays * 86400_000;
  const scored: ScoredNews[] = items.filter(n => n.time >= cutoff || !n.time).map(n => ({
    ...n, tone: scoreHeadline(n.title), catalyst: CATALYST.find(([re]) => re.test(n.title))?.[1], unverified: RUMOUR.test(n.title),
  }));
  const pos = scored.filter(n => n.tone > 0).length, neg = scored.filter(n => n.tone < 0).length;
  // weight verified headlines double vs rumour-style ones
  const total = scored.reduce((s, n) => s + n.tone * (n.unverified ? 0.5 : 1), 0);
  const avg = scored.length ? total / scored.length : 0;
  const evidence: Evidence | null = scored.length ? {
    label: 'News tone', score: avg > 0.5 ? 2 : avg > 0.15 ? 1 : avg < -0.5 ? -2 : avg < -0.15 ? -1 : 0,
    detail: `${scored.length} headlines in ${maxAgeDays} days: ${pos} positive, ${neg} negative (keyword scoring; rumour-style headlines down-weighted)`,
  } : null;
  return { items: scored, evidence, positive: pos, negative: neg, catalysts: Array.from(new Set(scored.map(n => n.catalyst).filter(Boolean) as string[])) };
}
