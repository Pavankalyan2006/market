/**
 * On-device ML prediction engine.
 *  - Directional model: L2 logistic regression on technical features, one model per short horizon.
 *  - Validation: expanding-window walk-forward with a purge gap = horizon (labels never overlap test rows → no look-ahead).
 *  - Baselines it must beat: "always majority class" and "20-day momentum sign". If it doesn't beat them, we say so
 *    and fall back to the historical base rate rather than pretending the model has skill.
 *  - Price ranges: empirical quantiles of past h-day log returns, rescaled by current vs long-run volatility.
 * Nothing here is a guarantee. All outputs are probabilistic estimates with stated sample sizes.
 */
import type { Candle } from '../data/types';
import { computeAll, at } from '../analytics/indicators';

export const HORIZONS = [
  { key: '1d', label: 'Next session', days: 1 },
  { key: '3d', label: '3 sessions', days: 3 },
  { key: '1w', label: '1 week', days: 5 },
  { key: '1m', label: '1 month', days: 21 },
  { key: '3m', label: '3 months', days: 63 },
  { key: '6m', label: '6 months', days: 126 },
  { key: '1y', label: '1 year', days: 252 },
] as const;
export type HorizonKey = (typeof HORIZONS)[number]['key'];

const FEATURE_NAMES = ['1d return', '5d return', '20d return', 'RSI', 'MACD histogram', 'vs 20-day avg', 'vs 50-day avg', 'Bollinger %B', 'ATR %', 'volume ratio', 'ADX'];

export function buildFeatures(cs: Candle[]) {
  const I = computeAll(cs);
  const c = I.c;
  const rows: (number[] | null)[] = cs.map((_, i) => {
    if (i < 60) return null;
    const s20 = at(I.sma20, i), s50 = at(I.sma50, i), r = at(I.rsi, i), h = at(I.macd.hist, i), u = at(I.bb.upper, i), l = at(I.bb.lower, i), a = at(I.atr, i), v20 = at(I.vol20, i), ad = at(I.adx.adx, i);
    if ([s20, s50, r, h, u, l, a, ad].some(x => x == null)) return null;
    return [
      c[i] / c[i - 1] - 1, c[i] / c[i - 5] - 1, c[i] / c[i - 20] - 1,
      (r as number) / 100 - 0.5, (h as number) / c[i], c[i] / (s20 as number) - 1, c[i] / (s50 as number) - 1,
      ((c[i] - (l as number)) / (((u as number) - (l as number)) || 1)) - 0.5, (a as number) / c[i],
      v20 ? Math.log(Math.max(1, I.v[i]) / Math.max(1, v20 as number)) : 0, (ad as number) / 100,
    ];
  });
  return { rows, I };
}

function standardize(X: number[][]) {
  const d = X[0].length, mu = new Array(d).fill(0), sd = new Array(d).fill(0);
  for (const x of X) x.forEach((v, j) => (mu[j] += v / X.length));
  for (const x of X) x.forEach((v, j) => (sd[j] += (v - mu[j]) ** 2 / X.length));
  for (let j = 0; j < d; j++) sd[j] = Math.sqrt(sd[j]) || 1;
  return { mu, sd, apply: (x: number[]) => x.map((v, j) => (v - mu[j]) / sd[j]) };
}
const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

function trainLogit(X: number[][], y: number[], l2 = 0.05, iters = 250, lr = 0.3) {
  const d = X[0].length; const w = new Array(d).fill(0); let b = 0;
  const n = X.length;
  for (let it = 0; it < iters; it++) {
    const gw = new Array(d).fill(0); let gb = 0;
    for (let i = 0; i < n; i++) {
      const p = sigmoid(X[i].reduce((s, v, j) => s + v * w[j], b));
      const e = p - y[i]; gb += e; for (let j = 0; j < d; j++) gw[j] += e * X[i][j];
    }
    for (let j = 0; j < d; j++) w[j] -= lr * (gw[j] / n + l2 * w[j]);
    b -= lr * (gb / n);
  }
  return { w, b, predict: (x: number[]) => sigmoid(x.reduce((s, v, j) => s + v * w[j], b)) };
}

export interface Metrics { n: number; accuracy: number; precision: number; recall: number; f1: number; brier: number; baselineMajority: number; baselineMomentum: number; calibration: { bucket: string; predicted: number; actual: number; n: number }[] }

function metrics(pred: number[], y: number[], mom: number[], majority: number[]): Metrics {
  let tp = 0, fp = 0, fn = 0, correct = 0, brier = 0, cm = 0, cmom = 0;
  pred.forEach((p, i) => {
    const yh = p >= 0.5 ? 1 : 0;
    if (yh === y[i]) correct++;
    if (yh === 1 && y[i] === 1) tp++; if (yh === 1 && y[i] === 0) fp++; if (yh === 0 && y[i] === 1) fn++;
    brier += (p - y[i]) ** 2;
    if (majority[i] === y[i]) cm++; if (mom[i] === y[i]) cmom++;
  });
  const n = pred.length || 1;
  const precision = tp / (tp + fp || 1), recall = tp / (tp + fn || 1);
  const buckets = [[0, 0.4], [0.4, 0.5], [0.5, 0.6], [0.6, 1.01]];
  const calibration = buckets.map(([a, b]) => {
    const idx = pred.map((p, i) => (p >= a && p < b ? i : -1)).filter(i => i >= 0);
    return { bucket: `${Math.round(a * 100)}–${Math.min(100, Math.round(b * 100))}%`, predicted: idx.reduce((s, i) => s + pred[i], 0) / (idx.length || 1), actual: idx.reduce((s, i) => s + y[i], 0) / (idx.length || 1), n: idx.length };
  });
  return { n: pred.length, accuracy: correct / n, precision, recall, f1: (2 * precision * recall) / (precision + recall || 1), brier: brier / n, baselineMajority: cm / n, baselineMomentum: cmom / n, calibration };
}

/** Walk-forward evaluation + final fit for one horizon. */
export function directionalModel(cs: Candle[], h: number) {
  const { rows } = buildFeatures(cs);
  const c = cs.map(x => x.c);
  const idx: number[] = [];
  for (let i = 0; i < cs.length - h; i++) if (rows[i]) idx.push(i);
  if (idx.length < 300) return null;
  const label = (i: number): number => (c[i + h] > c[i] ? 1 : 0);

  const minTrain = Math.max(250, Math.floor(idx.length * 0.5));
  const step = Math.max(10, Math.floor((idx.length - minTrain) / 8));
  const preds: number[] = [], ys: number[] = [], mom: number[] = [], maj: number[] = [];
  for (let start = minTrain; start < idx.length; start += step) {
    const testIdx = idx.slice(start, start + step);
    // purge: training rows whose label window reaches into the test period are dropped
    const firstTest = testIdx[0];
    const trainIdx = idx.slice(0, start).filter(i => i + h < firstTest);
    if (trainIdx.length < 200) continue;
    const Xtr = trainIdx.map(i => rows[i] as number[]), ytr = trainIdx.map(label);
    const st = standardize(Xtr);
    const m = trainLogit(Xtr.map(st.apply), ytr);
    const majority = ytr.reduce((s, v) => s + v, 0) / ytr.length >= 0.5 ? 1 : 0;
    for (const i of testIdx) {
      preds.push(m.predict(st.apply(rows[i] as number[]))); ys.push(label(i));
      mom.push(c[i] > c[i - 20] ? 1 : 0); maj.push(majority);
    }
  }
  if (preds.length < 50) return null;
  const evalM = metrics(preds, ys, mom, maj);

  // final model on everything with a known label
  const Xall = idx.map(i => rows[i] as number[]), yall = idx.map(label);
  const st = standardize(Xall);
  const m = trainLogit(Xall.map(st.apply), yall);
  const lastRow = rows[rows.length - 1];
  const pUp = lastRow ? m.predict(st.apply(lastRow)) : 0.5;
  const contributions = lastRow ? st.apply(lastRow).map((z, j) => ({ feature: FEATURE_NAMES[j], weight: z * m.w[j] })).sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, 4) : [];
  const baseRate = yall.reduce((s, v) => s + v, 0) / yall.length;
  const bestBaseline = Math.max(evalM.baselineMajority, evalM.baselineMomentum);
  const edge = evalM.accuracy - bestBaseline;
  return { pUp, baseRate, eval: evalM, edge, hasSkill: edge > 0.02 && evalM.n >= 100, contributions };
}

function quantile(sorted: number[], q: number) {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
const stdev = (a: number[]) => { const m = a.reduce((s, x) => s + x, 0) / (a.length || 1); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length || 1)); };

export interface HorizonPrediction {
  key: HorizonKey; label: string; days: number;
  bear: number; base: number; bull: number;          // price levels (10th / 50th / 90th pct)
  pUp: number; direction: 'Up' | 'Down' | 'Sideways';
  confidence: number;                                // 0-100, how much we trust this estimate
  method: string; samples: number;
  modelAccuracy?: number; baselineAccuracy?: number; hasSkill?: boolean;
  drivers: string[];
  notes: string[];
}

export interface PredictionReport { symbol: string; price: number; createdAt: number; dataAsOf: number; horizons: HorizonPrediction[]; volRegime: number; evals: Record<string, Metrics> }

export function predict(symbol: string, cs: Candle[]): PredictionReport {
  const c = cs.map(x => x.c);
  const price = c[c.length - 1];
  const lr = c.slice(1).map((x, i) => Math.log(x / c[i]));
  const vNow = stdev(lr.slice(-20)), vLong = stdev(lr.slice(-500)) || vNow;
  const volRegime = vLong ? Math.min(2.5, Math.max(0.5, vNow / vLong)) : 1;
  const evals: Record<string, Metrics> = {};

  const horizons = HORIZONS.map(H => {
    const h = H.days;
    const notes: string[] = [];
    const rets: number[] = [];
    for (let i = 0; i + h < c.length; i += h >= 21 ? 5 : 1) rets.push(Math.log(c[i + h] / c[i]));
    const independent = Math.floor((c.length - 1) / h);
    // de-mean then re-centre on a shrunk drift so a strong past trend doesn't dominate long horizons
    const mean = rets.reduce((s, x) => s + x, 0) / (rets.length || 1);
    const drift = mean * Math.min(1, independent / 30) * 0.5;
    const scaled = rets.map(r => (r - mean) * Math.sqrt(volRegime) + drift).sort((a, b) => a - b);
    const q10 = quantile(scaled, 0.1), q50 = quantile(scaled, 0.5), q90 = quantile(scaled, 0.9);
    const empiricalUp = rets.filter(r => r > 0).length / (rets.length || 1);

    let pUp = empiricalUp, method = 'Historical return distribution', modelAccuracy: number | undefined, baselineAccuracy: number | undefined, hasSkill: boolean | undefined;
    let drivers: string[] = [];
    let confidence = Math.min(60, independent * 1.2);
    if (h <= 21) {
      const m = directionalModel(cs, h);
      if (m) {
        evals[H.key] = m.eval;
        modelAccuracy = m.eval.accuracy; baselineAccuracy = Math.max(m.eval.baselineMajority, m.eval.baselineMomentum); hasSkill = m.hasSkill;
        if (m.hasSkill) {
          pUp = m.pUp; method = 'Logistic model (walk-forward validated)';
          confidence = Math.min(85, 40 + m.edge * 400 + Math.abs(m.pUp - 0.5) * 60);
          drivers = m.contributions.map(x => `${x.feature} ${x.weight >= 0 ? 'supports up' : 'supports down'}`);
        } else {
          notes.push(`Model did not beat simple baselines out-of-sample (${(m.eval.accuracy * 100).toFixed(0)}% vs ${(baselineAccuracy * 100).toFixed(0)}%), so the historical base rate is used instead.`);
          confidence = Math.min(40, confidence);
        }
      } else notes.push('Not enough history to validate a directional model.');
    } else {
      notes.push('Long horizon: based on the stock\'s own return history only. Few independent samples — treat as a wide scenario range.');
      if (independent < 8) { confidence = Math.min(confidence, 15); notes.push(`Only ${independent} non-overlapping ${H.label.toLowerCase()} periods in the data.`); }
    }
    const direction: HorizonPrediction['direction'] = pUp >= 0.55 ? 'Up' : pUp <= 0.45 ? 'Down' : 'Sideways';
    return {
      key: H.key, label: H.label, days: h,
      bear: price * Math.exp(q10), base: price * Math.exp(q50), bull: price * Math.exp(q90),
      pUp, direction, confidence: Math.round(Math.max(5, confidence)), method, samples: rets.length,
      modelAccuracy, baselineAccuracy, hasSkill, drivers, notes,
    } as HorizonPrediction;
  });
  return { symbol, price, createdAt: Date.now(), dataAsOf: cs[cs.length - 1].t, horizons, volRegime, evals };
}
