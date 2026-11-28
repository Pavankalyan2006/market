import React, { useMemo, useState } from 'react';
import { PanResponder, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Line, Path, Rect, Text as SvgText, G } from 'react-native-svg';
import type { Candle } from '../data/types';
import type { Series } from '../analytics/indicators';
import { useTheme } from './theme';
import { num } from '../lib/format';

function useWidth(initial = 320) {
  const [w, setW] = useState(initial);
  return { w, onLayout: (e: LayoutChangeEvent) => setW(Math.max(100, e.nativeEvent.layout.width)) };
}

const pathOf = (vals: (number | null | undefined)[], x: (i: number) => number, y: (v: number) => number) => {
  let d = '', pen = false;
  vals.forEach((v, i) => { if (v == null || !isFinite(v)) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; });
  return d;
};

export interface Overlay { values: Series; color: string; label: string; dashed?: boolean }

export function PriceChart({ candles, overlays = [], mode = 'candle', height = 260, levels = [], intraday }: { candles: Candle[]; overlays?: Overlay[]; mode?: 'candle' | 'line'; height?: number; levels?: { y: number; color: string; label: string }[]; intraday?: boolean }) {
  const t = useTheme();
  const { w, onLayout } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const n = candles.length;
  const priceH = height * 0.76, volTop = priceH + 6, volH = height - volTop - 14;
  const all = useMemo(() => {
    const v = candles.flatMap(c => [c.h, c.l]);
    overlays.forEach(o => o.values.forEach(x => x != null && v.push(x)));
    levels.forEach(l => { const lo = Math.min(...candles.map(c => c.l)), hi = Math.max(...candles.map(c => c.h)); if (l.y > lo * 0.97 && l.y < hi * 1.03) v.push(l.y); });
    return v;
  }, [candles, overlays, levels]);
  const lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * 0.06 || 1;
  const x = (i: number) => (n <= 1 ? w / 2 : 6 + (i / (n - 1)) * (w - 52));
  const y = (v: number) => 6 + (1 - (v - lo + pad) / (hi - lo + 2 * pad)) * (priceH - 12);
  const vmax = Math.max(1, ...candles.map(c => c.v));
  const bw = Math.max(1, Math.min(10, ((w - 52) / Math.max(1, n)) * 0.7));
  const up = n > 1 && candles[n - 1].c >= candles[0].c;

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderGrant: e => setHover(Math.round(((e.nativeEvent.locationX - 6) / Math.max(1, w - 52)) * (n - 1))),
    onPanResponderMove: e => setHover(Math.max(0, Math.min(n - 1, Math.round(((e.nativeEvent.locationX - 6) / Math.max(1, w - 52)) * (n - 1))))),
    onPanResponderRelease: () => setHover(null), onPanResponderTerminate: () => setHover(null),
  }), [w, n]);

  if (!n) return <View style={{ height, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: t.mute }}>No chart data</Text></View>;
  const hc = hover != null ? candles[Math.max(0, Math.min(n - 1, hover))] : null;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => lo - pad + (hi - lo + 2 * pad) * (1 - f));
  const fmtT = (ts: number) => new Date(ts).toLocaleString('en-IN', intraday ? { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: '2-digit' });

  return (
    <View onLayout={onLayout} {...pan.panHandlers}>
      <View style={{ height: 18, flexDirection: 'row', justifyContent: 'space-between' }}>
        {hc ? <Text style={{ color: t.text, fontSize: 11.5 }}>{fmtT(hc.t)}  O {num(hc.o)}  H {num(hc.h)}  L {num(hc.l)}  C {num(hc.c)}</Text> : <Text style={{ color: t.faint, fontSize: 11 }}>Drag on the chart to inspect</Text>}
      </View>
      <Svg width={w} height={height}>
        {ticks.map((v, i) => <G key={i}><Line x1={0} x2={w - 46} y1={y(v)} y2={y(v)} stroke={t.chart.grid} strokeWidth={1} /><SvgText x={w - 2} y={y(v) + 4} fill={t.faint} fontSize={9.5} textAnchor="end">{num(v, v > 1000 ? 0 : 2)}</SvgText></G>)}
        {levels.map((l, i) => l.y > lo - pad && l.y < hi + pad ? <G key={'l' + i}><Line x1={0} x2={w - 46} y1={y(l.y)} y2={y(l.y)} stroke={l.color} strokeDasharray="4,4" strokeWidth={1} /><SvgText x={4} y={y(l.y) - 3} fill={l.color} fontSize={9}>{l.label}</SvgText></G> : null)}
        {candles.map((c, i) => <Rect key={'v' + i} x={x(i) - bw / 2} y={volTop + volH * (1 - c.v / vmax)} width={bw} height={Math.max(0.5, (volH * c.v) / vmax)} fill={c.c >= c.o ? t.up : t.down} opacity={0.35} />)}
        {mode === 'candle' && n <= 260
          ? candles.map((c, i) => { const col = c.c >= c.o ? t.up : t.down; return <G key={i}><Line x1={x(i)} x2={x(i)} y1={y(c.h)} y2={y(c.l)} stroke={col} strokeWidth={1} /><Rect x={x(i) - bw / 2} y={y(Math.max(c.o, c.c))} width={bw} height={Math.max(1, Math.abs(y(c.o) - y(c.c)))} fill={col} /></G>; })
          : <Path d={pathOf(candles.map(c => c.c), x, y)} stroke={up ? t.up : t.down} strokeWidth={2} fill="none" />}
        {overlays.map(o => <Path key={o.label} d={pathOf(o.values, x, y)} stroke={o.color} strokeWidth={1.3} fill="none" strokeDasharray={o.dashed ? '5,4' : undefined} />)}
        {hc && hover != null ? <G><Line x1={x(hover)} x2={x(hover)} y1={0} y2={height - 12} stroke={t.mute} strokeWidth={1} strokeDasharray="3,3" /><Line x1={0} x2={w - 46} y1={y(hc.c)} y2={y(hc.c)} stroke={t.mute} strokeWidth={0.8} strokeDasharray="3,3" /></G> : null}
        <SvgText x={4} y={height - 2} fill={t.faint} fontSize={9.5}>{fmtT(candles[0].t)}</SvgText>
        <SvgText x={w - 48} y={height - 2} fill={t.faint} fontSize={9.5} textAnchor="end">{fmtT(candles[n - 1].t)}</SvgText>
      </Svg>
      {overlays.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 }}>{overlays.map(o => <Text key={o.label} style={{ color: o.color, fontSize: 11, marginRight: 12 }}>━ {o.label}</Text>)}</View> : null}
    </View>
  );
}

/** Oscillator panel (RSI / MACD) */
export function IndicatorPanel({ series, height = 90, bands, histogram, color, label }: { series: Series[]; height?: number; bands?: number[]; histogram?: Series; color?: string[]; label: string }) {
  const t = useTheme(); const { w, onLayout } = useWidth();
  const vals = [...series.flat(), ...(histogram ?? []), ...(bands ?? [])].filter((v): v is number => v != null && isFinite(v));
  if (!vals.length) return null;
  const lo = Math.min(...vals), hi = Math.max(...vals), n = series[0].length;
  const x = (i: number) => 4 + (i / Math.max(1, n - 1)) * (w - 50), y = (v: number) => 4 + (1 - (v - lo) / ((hi - lo) || 1)) * (height - 8);
  const bw = Math.max(1, ((w - 50) / n) * 0.7);
  return (
    <View onLayout={onLayout} style={{ marginTop: 6 }}>
      <Text style={{ color: t.mute, fontSize: 11 }}>{label}</Text>
      <Svg width={w} height={height}>
        {bands?.map(b => <G key={b}><Line x1={0} x2={w - 46} y1={y(b)} y2={y(b)} stroke={t.chart.grid} strokeDasharray="3,3" /><SvgText x={w - 2} y={y(b) + 3} fill={t.faint} fontSize={9} textAnchor="end">{b}</SvgText></G>)}
        {histogram?.map((v, i) => v == null ? null : <Rect key={i} x={x(i) - bw / 2} y={Math.min(y(v), y(0))} width={bw} height={Math.max(0.5, Math.abs(y(v) - y(0)))} fill={v >= 0 ? t.up : t.down} opacity={0.5} />)}
        {series.map((s, k) => <Path key={k} d={pathOf(s, x, y)} stroke={color?.[k] ?? t.accent} strokeWidth={1.4} fill="none" />)}
      </Svg>
    </View>
  );
}

export function LineChart({ series, height = 180, format = (v: number) => num(v, 0) }: { series: { values: { t: number; v: number }[]; color: string; label: string }[]; height?: number; format?: (v: number) => string }) {
  const t = useTheme(); const { w, onLayout } = useWidth();
  const all = series.flatMap(s => s.values.map(p => p.v));
  if (!all.length) return null;
  const lo = Math.min(...all), hi = Math.max(...all), n = Math.max(...series.map(s => s.values.length));
  const x = (i: number) => 4 + (i / Math.max(1, n - 1)) * (w - 56), y = (v: number) => 6 + (1 - (v - lo) / ((hi - lo) || 1)) * (height - 22);
  return (
    <View onLayout={onLayout}>
      <Svg width={w} height={height}>
        {[lo, (lo + hi) / 2, hi].map((v, i) => <G key={i}><Line x1={0} x2={w - 52} y1={y(v)} y2={y(v)} stroke={t.chart.grid} /><SvgText x={w - 2} y={y(v) + 4} fill={t.faint} fontSize={9.5} textAnchor="end">{format(v)}</SvgText></G>)}
        {series.map(s => <Path key={s.label} d={pathOf(s.values.map(p => p.v), x, y)} stroke={s.color} strokeWidth={1.8} fill="none" />)}
        <SvgText x={4} y={height - 2} fill={t.faint} fontSize={9.5}>{new Date(series[0].values[0].t).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })}</SvgText>
        <SvgText x={w - 54} y={height - 2} fill={t.faint} fontSize={9.5} textAnchor="end">{new Date(series[0].values[series[0].values.length - 1].t).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })}</SvgText>
      </Svg>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{series.map(s => <Text key={s.label} style={{ color: s.color, fontSize: 11, marginRight: 12 }}>━ {s.label}</Text>)}</View>
    </View>
  );
}

export function Sparkline({ values, width = 70, height = 26, color }: { values: number[]; width?: number; height?: number; color?: string }) {
  const t = useTheme();
  if (values.length < 2) return <View style={{ width, height }} />;
  const lo = Math.min(...values), hi = Math.max(...values);
  const x = (i: number) => (i / (values.length - 1)) * width, y = (v: number) => 2 + (1 - (v - lo) / ((hi - lo) || 1)) * (height - 4);
  return <Svg width={width} height={height}><Path d={pathOf(values, x, y)} stroke={color ?? (values[values.length - 1] >= values[0] ? t.up : t.down)} strokeWidth={1.5} fill="none" /></Svg>;
}

export function HBar({ label, value, max, right }: { label: string; value: number; max: number; right?: string }) {
  const t = useTheme(); const f = Math.min(1, Math.abs(value) / (max || 1));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 5 }}>
      <Text style={{ color: t.text, fontSize: 12.5, width: 118 }} numberOfLines={1}>{label}</Text>
      <View style={{ flex: 1, height: 10, flexDirection: 'row', backgroundColor: t.card2, borderRadius: 5, overflow: 'hidden' }}>
        <View style={{ width: `${f * 100}%`, backgroundColor: value >= 0 ? t.up : t.down, borderRadius: 5 }} />
      </View>
      <Text style={{ color: value >= 0 ? t.up : t.down, fontSize: 12, fontWeight: '700', width: 62, textAlign: 'right' }}>{right ?? value.toFixed(2)}</Text>
    </View>
  );
}

export function Donut({ parts, size = 120 }: { parts: { label: string; value: number; color: string }[]; size?: number }) {
  const t = useTheme(); const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const r = size / 2 - 10, cx = size / 2, cy = size / 2;
  let a0 = -Math.PI / 2;
  const arcs = parts.map(p => {
    const a1 = a0 + (p.value / total) * Math.PI * 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const d = parts.length === 1 ? `M${cx},${cy - r} A${r},${r} 0 1 1 ${cx - 0.01},${cy - r}` : `M${cx + r * Math.cos(a0)},${cy + r * Math.sin(a0)} A${r},${r} 0 ${large} 1 ${cx + r * Math.cos(a1)},${cy + r * Math.sin(a1)}`;
    a0 = a1; return { d, color: p.color };
  });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Svg width={size} height={size}>{arcs.map((a, i) => <Path key={i} d={a.d} stroke={a.color} strokeWidth={16} fill="none" />)}</Svg>
      <View style={{ marginLeft: 14, flex: 1 }}>{parts.map(p => <Text key={p.label} style={{ color: t.text, fontSize: 12, marginBottom: 3 }} numberOfLines={1}><Text style={{ color: p.color }}>● </Text>{p.label} · {((p.value / total) * 100).toFixed(1)}%</Text>)}</View>
    </View>
  );
}
export const PALETTE = ['#5B8CFF', '#1DB97A', '#F59E0B', '#A78BFA', '#F472B6', '#38BDF8', '#F0525B', '#84CC16', '#E879F9', '#FB923C', '#2DD4BF', '#94A3B8'];
