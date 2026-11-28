import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { backend, BackendError } from '../ai/backend';
import { Btn, Card, Disclaimer, ErrorCard, Grid, H, KV, Pill, Row, Screen, Segmented, SkeletonCard, T } from '../ui/components';
import { HBar, Sparkline } from '../ui/charts';
import { useTheme } from '../ui/theme';
import { fmtDateTime } from '../lib/time';

type Tab = 'regime' | 'sectors' | 'macro' | 'data';
const errMsg = (e: unknown) => (e instanceof BackendError ? e.message : String((e as any)?.message ?? e));

export default function MarketIntel() {
  const [tab, setTab] = useState<Tab>('regime');
  return (
    <Screen>
      <Segmented value={tab} onChange={setTab} options={[{ label: 'Regime', value: 'regime' }, { label: 'Sectors', value: 'sectors' }, { label: 'Macro', value: 'macro' }, { label: 'Data health', value: 'data' }]} />
      {tab === 'regime' && <Regime />}
      {tab === 'sectors' && <Sectors />}
      {tab === 'macro' && <Macro />}
      {tab === 'data' && <DataHealth />}
      <Disclaimer />
    </Screen>
  );
}

function regimeColor(t: ReturnType<typeof useTheme>, l: string) {
  return l.includes('bullish') ? t.up : l.includes('bearish') ? t.down : l === 'High volatility' ? t.warn : t.mute;
}

function Regime() {
  const t = useTheme();
  const q = useQuery({ queryKey: ['regime'], queryFn: backend.marketRegime, retry: 0 });
  if (q.isLoading) return <SkeletonCard lines={6} />;
  if (q.error) return <ErrorCard error={errMsg(q.error)} onRetry={() => q.refetch()} />;
  const r = q.data;
  const e = r.evidence;
  return <>
    <Card style={{ borderColor: regimeColor(t, r.regime) }}>
      <T faint size={11.5}>Market regime · end of day {r.as_of}</T>
      <Text style={{ color: regimeColor(t, r.regime), fontSize: 26, fontWeight: '800', marginVertical: 4 }}>{r.regime}</Text>
      <Grid>
        <KV label="NIFTY 50" value={String(e.nifty)} />
        <KV label="50 / 200-DMA" value={`${e.sma50} / ${e.sma200}`} />
        <KV label="Trend score (−4…+4)" value={String(e.trend_score)} />
        <KV label="Stocks above 50-DMA" value={`${Math.round((e.breadth_above_50dma ?? 0) * 100)}%`} />
        <KV label="Stocks above 200-DMA" value={`${Math.round((e.breadth_above_200dma ?? 0) * 100)}%`} />
        <KV label="Last session A/D" value={`${r.advance_decline_last_session.advancers} / ${r.advance_decline_last_session.decliners}`} />
        <KV label="India VIX" value={String(e.india_vix ?? '—')} />
        <KV label="NIFTY 20d vol (1y median)" value={`${e.nifty_vol20_pct}% (${e.nifty_vol20_median_1y_pct}%)`} />
        <KV label="Avg stock correlation (60d)" value={String(r.avg_pairwise_corr_60d ?? '—')} />
        <KV label="S&P 500, 1 month" value={r.sp500_1m_pct != null ? `${r.sp500_1m_pct.toFixed(2)}%` : '—'} />
      </Grid>
    </Card>
    <Card style={{ borderColor: t.warn }}>
      <H>Conflicting indicators</H>
      {r.conflicting_indicators.length ? r.conflicting_indicators.map((c: string) => <T key={c} size={13} color={t.warn}>⚠ {c}</T>) : <T mute size={13}>None detected.</T>}
      <T bold size={13} style={{ marginTop: 8 }}>What would invalidate this view</T>
      <T mute size={12.5}>• Bullish: {r.invalidation.bullish_regimes}</T>
      <T mute size={12.5}>• Bearish: {r.invalidation.bearish_regimes}</T>
    </Card>
    <Card>
      <H>Regime history (weekly, point-in-time)</H>
      {r.history.slice(-12).reverse().map((h: any) => <Row key={h.date}><T size={12.5} style={{ width: 96 }}>{h.date}</T><T size={12.5} bold color={regimeColor(t, h.label)} style={{ flex: 1 }}>{h.label}</T><T faint size={11.5}>breadth {Math.round((h.breadth_above_50dma ?? 0) * 100)}%</T></Row>)}
    </Card>
    <Card>
      <H>What happened next, by regime (NIFTY, next 20 sessions)</H>
      {Object.entries(r.conditional_forward_returns_by_regime).map(([k, v]: [string, any]) => <Row key={k}><T size={12.5} style={{ flex: 1 }}>{k}</T><T size={12.5}>{v.median_fwd20_pct > 0 ? '+' : ''}{v.median_fwd20_pct}% median · {Math.round(v.pct_positive * 100)}% up</T><T faint size={11}>  n={v.samples}</T></Row>)}
      <T faint size={11} style={{ marginTop: 6 }}>Historical observations over about 4 years. Samples are small and not independent, so they don't predict what comes next.</T>
    </Card>
    <Card><T faint size={11}>{r.method}</T></Card>
  </>;
}

function Sectors() {
  const t = useTheme();
  const q = useQuery({ queryKey: ['sectors'], queryFn: backend.sectors, retry: 0 });
  const [w, setW] = useState('3m');
  if (q.isLoading) return <SkeletonCard lines={8} />;
  if (q.error) return <ErrorCard error={errMsg(q.error)} onRetry={() => q.refetch()} />;
  const s = q.data;
  const ok = s.sectors.filter((x: any) => x.status === 'ok');
  const max = Math.max(...ok.map((x: any) => Math.abs(x.relative_strength_vs_nifty_pct[w] ?? 0)), 1);
  const qc: Record<string, string> = { Leading: t.up, Improving: t.accent, Weakening: t.warn, Lagging: t.down };
  return <>
    <Card>
      <H>Relative strength vs NIFTY 50</H>
      <Segmented scroll value={w} onChange={setW} options={['1d', '1w', '1m', '3m', '6m', '1y'].map(x => ({ label: x, value: x }))} />
      {ok.sort((a: any, b: any) => (b.relative_strength_vs_nifty_pct[w] ?? -99) - (a.relative_strength_vs_nifty_pct[w] ?? -99)).map((x: any) =>
        <HBar key={x.sector} label={x.sector.replace('NIFTY ', '')} value={x.relative_strength_vs_nifty_pct[w] ?? 0} max={max} right={`${(x.relative_strength_vs_nifty_pct[w] ?? 0) > 0 ? '+' : ''}${x.relative_strength_vs_nifty_pct[w]}`} />)}
      <T faint size={11}>Percentage points of out- or under-performance vs NIFTY 50 over the window. As of {s.as_of}.</T>
    </Card>
    <Card>
      <H>Rotation map</H>
      {['Leading', 'Improving', 'Weakening', 'Lagging'].map(qd => (
        <View key={qd} style={{ marginBottom: 8 }}>
          <T bold size={13} color={qc[qd]}>{qd}</T>
          <T size={12.5} mute>{ok.filter((x: any) => x.rotation_quadrant === qd).map((x: any) => x.sector.replace('NIFTY ', '')).join(', ') || '—'}</T>
        </View>))}
      <T faint size={11}>Leading: strong and still strengthening relative to NIFTY. Weakening: strong but fading. Improving: weak but turning up. Lagging: weak and weakening. Based on price only. Fund flows are not inferred.</T>
    </Card>
    {ok.map((x: any) => (
      <Card key={x.sector}>
        <H right={<Pill small label={x.rotation_quadrant} color={qc[x.rotation_quadrant]} />}>{x.sector}</H>
        <Grid>
          {Object.entries(x.returns_pct).map(([k, v]: [string, any]) => <KV key={k} label={`Return ${k}`} value={v == null ? '—' : `${v > 0 ? '+' : ''}${v}%`} color={v > 0 ? t.up : v < 0 ? t.down : undefined} />)}
          <KV label="Breadth (members > 50-DMA)" value={x.breadth_above_50dma == null ? '—' : `${Math.round(x.breadth_above_50dma * 100)}% of ${x.members_in_universe}`} />
          <KV label="Up weeks (last 12)" value={`${Math.round(x.trend_consistency_12w * 100)}%`} />
        </Grid>
        <T faint size={11.5}>{x.above_200dma ? 'Above' : 'Below'} its 200-DMA{x.breakout_55d ? ' · 55-session breakout' : ''}{x.breakdown_55d ? ' · 55-session breakdown' : ''}</T>
      </Card>))}
    <Card><T faint size={11}>{Object.entries(s.unavailable).map(([k, v]) => `${k}: ${v}`).join(' · ')}</T></Card>
  </>;
}

function Macro() {
  const t = useTheme();
  const q = useQuery({ queryKey: ['macro'], queryFn: backend.macro, retry: 0 });
  if (q.isLoading) return <SkeletonCard lines={8} />;
  if (q.error) return <ErrorCard error={errMsg(q.error)} onRetry={() => q.refetch()} />;
  const m = q.data;
  const cols = ['USD/INR', 'Brent crude (USD)', 'US 10Y yield (%)', 'S&P 500'];
  return <>
    <Card>
      <H>Global & macro indicators</H>
      {m.indicators.filter((i: any) => i.status === 'ok').map((i: any) => (
        <Row key={i.symbol}>
          <View style={{ flex: 1 }}><T bold size={13.5}>{i.name}</T><T faint size={11}>{i.date} · 1m {i.change_1m_pct > 0 ? '+' : ''}{i.change_1m_pct}% · 1y {i.change_1y_pct > 0 ? '+' : ''}{i.change_1y_pct}%</T></View>
          <Sparkline values={i.spark} />
          <T size={14} style={{ width: 80, textAlign: 'right' }}>{i.value.toLocaleString('en-IN')}</T>
        </Row>))}
      <T faint size={11} style={{ marginTop: 6 }}>Source: unofficial end-of-day data. Not live.</T>
    </Card>
    <Card>
      <H>Sector co-movement (1-year daily correlation)</H>
      <View style={{ flexDirection: 'row' }}><T faint size={10.5} style={{ width: 92 }}> </T>{cols.map(c => <T key={c} faint size={10} style={{ flex: 1, textAlign: 'center' }}>{c.split(' (')[0]}</T>)}</View>
      {m.sector_correlations_1y.map((r: any) => (
        <View key={r.sector} style={{ flexDirection: 'row', paddingVertical: 4 }}>
          <T size={11.5} style={{ width: 92 }} numberOfLines={1}>{r.sector.replace('NIFTY ', '')}</T>
          {cols.map(c => { const v = r[c]; return <View key={c} style={{ flex: 1, alignItems: 'center' }}><View style={{ backgroundColor: v == null ? t.card2 : v > 0 ? t.upBg : t.downBg, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}><T size={11.5}>{v == null ? '—' : v.toFixed(2)}</T></View></View>; })}
        </View>))}
      <T faint size={11} style={{ marginTop: 6 }}>{m.note}</T>
    </Card>
    <Card style={{ borderColor: t.warn }}>
      <H>Not available yet</H>
      {Object.entries(m.unavailable).map(([k, v]) => <T key={k} size={12.5} mute>• <Text style={{ fontWeight: '700' }}>{k}</Text>: {String(v)}</T>)}
    </Card>
  </>;
}

function DataHealth() {
  const t = useTheme();
  const q = useQuery({ queryKey: ['freshness'], queryFn: backend.freshness, retry: 0 });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const refresh = async () => { setBusy(true); setMsg(null); try { const r = await backend.refreshMarketData(); setMsg(`${r.ok} updated, ${r.failed} failed, ${r.rows_new} new rows; ${r.forecasts?.resolved ?? 0} forecasts resolved`); q.refetch(); } catch (e) { setMsg(errMsg(e)); } finally { setBusy(false); } };
  if (q.isLoading) return <SkeletonCard lines={6} />;
  if (q.error) return <ErrorCard error={errMsg(q.error)} onRetry={() => q.refetch()} />;
  const d = q.data;
  return <>
    <Card>
      <H right={<Pill small label={d.problems.length ? `${d.problems.length} issues` : 'healthy'} color={d.problems.length ? t.warn : t.up} />}>Market data store</H>
      <Grid><KV label="Latest trading day" value={d.latest_trading_day} /><KV label="Instruments" value={String(d.instruments)} /></Grid>
      <T faint size={11.5}>{d.data_class} · checked {fmtDateTime(Date.parse(d.checked_at))}</T>
      <Btn title="Refresh market data" loading={busy} onPress={refresh} style={{ marginTop: 8 }} />
      {msg ? <T size={12} mute style={{ marginTop: 6 }}>{msg}</T> : null}
    </Card>
    <Card>
      <H>Issues found</H>
      {d.problems.length ? d.problems.map((p: any) => <Row key={p.symbol}><T size={12.5} style={{ flex: 1 }}>{p.symbol}</T><T faint size={11.5}>{p.missing_trading_days ? `${p.missing_trading_days} missing days ` : ''}{p.stale_vs_nifty_days ? `stale ${p.stale_vs_nifty_days}d ` : ''}{p.last_ingest === 'failed' ? 'last fetch failed' : ''}{p.suspicious_jumps_gt20pct ? ` ${p.suspicious_jumps_gt20pct} jumps >20%` : ''}</T></Row>) : <T mute size={13}>No problems detected.</T>}
      <T faint size={11} style={{ marginTop: 6 }}>No history from the source: {d.no_history_available.join(', ')}.</T>
    </Card>
  </>;
}
