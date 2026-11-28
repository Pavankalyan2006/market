import type { Candle } from '../data/types';

export type Series = (number | null)[];

export function sma(a: number[], n: number): Series {
  const out: Series = new Array(a.length).fill(null);
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    s += a[i];
    if (i >= n) s -= a[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}

export function ema(a: Series, n: number): Series {
  const out: Series = new Array(a.length).fill(null);
  const k = 2 / (n + 1);
  let prev: number | null = null, count = 0, seed = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x == null) continue;
    if (prev == null) {
      seed += x; count++;
      if (count === n) { prev = seed / n; out[i] = prev; }
      continue;
    }
    prev = x * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder smoothing */
function rma(a: number[], n: number): Series {
  const out: Series = new Array(a.length).fill(null);
  let prev: number | null = null, s = 0;
  for (let i = 0; i < a.length; i++) {
    if (prev == null) { s += a[i]; if (i === n - 1) { prev = s / n; out[i] = prev; } continue; }
    prev = (prev * (n - 1) + a[i]) / n; out[i] = prev;
  }
  return out;
}

export function rsi(c: number[], n = 14): Series {
  const up: number[] = [0], dn: number[] = [0];
  for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1]; up.push(Math.max(d, 0)); dn.push(Math.max(-d, 0)); }
  const au = rma(up.slice(1), n), ad = rma(dn.slice(1), n);
  const out: Series = [null];
  for (let i = 0; i < au.length; i++) {
    const u = au[i], d = ad[i];
    out.push(u == null || d == null ? null : d === 0 ? 100 : 100 - 100 / (1 + u / d));
  }
  return out;
}

export function macd(c: number[], f = 12, s = 26, sig = 9) {
  const ef = ema(c, f), es = ema(c, s);
  const line: Series = c.map((_, i) => (ef[i] != null && es[i] != null ? (ef[i] as number) - (es[i] as number) : null));
  const signal = ema(line, sig);
  const hist: Series = line.map((x, i) => (x != null && signal[i] != null ? x - (signal[i] as number) : null));
  return { line, signal, hist };
}

export function bollinger(c: number[], n = 20, k = 2) {
  const mid = sma(c, n);
  const upper: Series = [], lower: Series = [], width: Series = [];
  for (let i = 0; i < c.length; i++) {
    if (mid[i] == null) { upper.push(null); lower.push(null); width.push(null); continue; }
    const s = c.slice(i - n + 1, i + 1), m = mid[i] as number;
    const sd = Math.sqrt(s.reduce((acc, x) => acc + (x - m) ** 2, 0) / n);
    upper.push(m + k * sd); lower.push(m - k * sd); width.push((2 * k * sd) / m);
  }
  return { mid, upper, lower, width };
}

export function trueRange(cs: Candle[]) {
  return cs.map((x, i) => (i === 0 ? x.h - x.l : Math.max(x.h - x.l, Math.abs(x.h - cs[i - 1].c), Math.abs(x.l - cs[i - 1].c))));
}
export const atr = (cs: Candle[], n = 14) => rma(trueRange(cs), n);

export function adx(cs: Candle[], n = 14) {
  const pdm: number[] = [0], ndm: number[] = [0];
  for (let i = 1; i < cs.length; i++) {
    const up = cs[i].h - cs[i - 1].h, dn = cs[i - 1].l - cs[i].l;
    pdm.push(up > dn && up > 0 ? up : 0); ndm.push(dn > up && dn > 0 ? dn : 0);
  }
  const tr = rma(trueRange(cs), n), sp = rma(pdm, n), sn = rma(ndm, n);
  const pdi: Series = [], ndi: Series = [], dx: number[] = [];
  const dxIdx: number[] = [];
  for (let i = 0; i < cs.length; i++) {
    if (tr[i] == null || !tr[i]) { pdi.push(null); ndi.push(null); continue; }
    const p = (100 * (sp[i] as number)) / (tr[i] as number), m = (100 * (sn[i] as number)) / (tr[i] as number);
    pdi.push(p); ndi.push(m); dx.push(p + m === 0 ? 0 : (100 * Math.abs(p - m)) / (p + m)); dxIdx.push(i);
  }
  const adxS = rma(dx, n);
  const out: Series = new Array(cs.length).fill(null);
  adxS.forEach((v, j) => { out[dxIdx[j]] = v; });
  return { adx: out, plusDI: pdi, minusDI: ndi };
}

/** Session VWAP for intraday candles (resets each IST day); cumulative VWAP otherwise. */
export function vwap(cs: Candle[]): Series {
  const out: Series = []; let pv = 0, vv = 0, day = -1;
  for (const x of cs) {
    const d = new Date(x.t + 330 * 60_000).getUTCDate();
    if (d !== day) { pv = 0; vv = 0; day = d; }
    const tp = (x.h + x.l + x.c) / 3; pv += tp * x.v; vv += x.v;
    out.push(vv ? pv / vv : null);
  }
  return out;
}

export function obv(cs: Candle[]) {
  const out: number[] = [0];
  for (let i = 1; i < cs.length; i++) out.push(out[i - 1] + (cs[i].c > cs[i - 1].c ? cs[i].v : cs[i].c < cs[i - 1].c ? -cs[i].v : 0));
  return out;
}

/** Support/resistance from clustered swing highs/lows (fractal pivots). */
export function supportResistance(cs: Candle[], lookback = 250, w = 3) {
  const s = cs.slice(-lookback);
  const pivots: { p: number; kind: 'H' | 'L' }[] = [];
  for (let i = w; i < s.length - w; i++) {
    const win = s.slice(i - w, i + w + 1);
    if (s[i].h === Math.max(...win.map(x => x.h))) pivots.push({ p: s[i].h, kind: 'H' });
    if (s[i].l === Math.min(...win.map(x => x.l))) pivots.push({ p: s[i].l, kind: 'L' });
  }
  const last = s[s.length - 1]?.c ?? 0;
  const tol = last * 0.012;
  const clusters: { level: number; touches: number }[] = [];
  for (const pv of pivots.sort((a, b) => a.p - b.p)) {
    const c = clusters.find(k => Math.abs(k.level - pv.p) <= tol);
    if (c) { c.level = (c.level * c.touches + pv.p) / (c.touches + 1); c.touches++; } else clusters.push({ level: pv.p, touches: 1 });
  }
  const strong = clusters.filter(c => c.touches >= 2);
  const supports = strong.filter(c => c.level < last).sort((a, b) => b.level - a.level).slice(0, 3);
  const resistances = strong.filter(c => c.level > last).sort((a, b) => a.level - b.level).slice(0, 3);
  return { supports, resistances };
}

/** Volume-at-price histogram over the visible window. */
export function volumeProfile(cs: Candle[], bins = 20) {
  if (!cs.length) return { bins: [] as { lo: number; hi: number; vol: number }[], poc: undefined as number | undefined };
  const lo = Math.min(...cs.map(c => c.l)), hi = Math.max(...cs.map(c => c.h));
  const step = (hi - lo) / bins || 1;
  const out = Array.from({ length: bins }, (_, i) => ({ lo: lo + i * step, hi: lo + (i + 1) * step, vol: 0 }));
  for (const c of cs) { const tp = (c.h + c.l + c.c) / 3; const i = Math.min(bins - 1, Math.floor((tp - lo) / step)); out[i].vol += c.v; }
  const poc = out.reduce((a, b) => (b.vol > a.vol ? b : a));
  return { bins: out, poc: (poc.lo + poc.hi) / 2 };
}

export const last = (s: Series): number | undefined => { for (let i = s.length - 1; i >= 0; i--) if (s[i] != null) return s[i] as number; return undefined; };
export const at = (s: Series, i: number): number | undefined => (s[i] == null ? undefined : (s[i] as number));

/** All indicators computed once per candle set. */
export function computeAll(cs: Candle[]) {
  const c = cs.map(x => x.c), v = cs.map(x => x.v);
  return {
    c, v,
    sma20: sma(c, 20), sma50: sma(c, 50), sma200: sma(c, 200),
    ema9: ema(c, 9), ema21: ema(c, 21), ema50: ema(c, 50),
    rsi: rsi(c), macd: macd(c), bb: bollinger(c), atr: atr(cs), adx: adx(cs), vwap: vwap(cs), obv: obv(cs),
    vol20: sma(v, 20),
  };
}
export type IndicatorSet = ReturnType<typeof computeAll>;
