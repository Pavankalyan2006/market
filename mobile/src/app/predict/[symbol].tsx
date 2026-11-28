import React, { useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Line, Rect, Text as SvgText } from 'react-native-svg';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { backend, BackendError, type PerspectivePrediction, type PerspectiveView } from '../../ai/backend';
import { displaySymbol } from '../../data/universe';
import { Btn, Card, Disclaimer, ErrorCard, Grid, H, KV, Pill, Row, Screen, Segmented, SkeletonCard, T } from '../../ui/components';
import { useTheme } from '../../ui/theme';
import { inr } from '../../lib/format';
import { fmtDateTime } from '../../lib/time';

const VIEW_ORDER = ['statistical', 'trend', 'mean_reversion', 'momentum'];

export default function PredictScreen() {
  const t = useTheme();
  const { symbol: raw } = useLocalSearchParams<{ symbol: string }>();
  const symbol = String(raw);
  const q = useQuery({ queryKey: ['perspectives', symbol], queryFn: () => backend.predictPerspectives(symbol), retry: 0, staleTime: 10 * 60_000 });
  const [hz, setHz] = useState('20');
  const d = q.data;
  const h = d?.horizons.find(x => String(x.horizon_sessions) === hz);
  return (
    <>
      <Stack.Screen options={{ title: `${displaySymbol(symbol)} · Predictions` }} />
      <Screen onRefresh={() => q.refetch()} refreshing={q.isRefetching}>
        {q.isLoading ? <><T faint size={12}>Fitting and back-testing every perspective on 5 years of data…</T><SkeletonCard lines={5} /><SkeletonCard lines={6} /></>
          : q.error ? <ErrorCard error={q.error instanceof BackendError ? q.error.message : q.error} onRetry={() => q.refetch()} />
          : d && h ? <>
            <Card>
              <T mute size={13}>{d.name}</T>
              <T size={28} bold="heavy">{inr(d.current_price)}</T>
              <T faint size={11.5}>Price as of {fmtDateTime(Date.parse(d.price_time))} (delayed) · model run {fmtDateTime(Date.parse(d.generated_at))} · {d.engine_version}</T>
            </Card>
            <Segmented value={hz} onChange={setHz} options={d.horizons.map(x => ({ label: `${x.horizon_sessions} session${x.horizon_sessions > 1 ? 's' : ''}`, value: String(x.horizon_sessions) }))} />

            <Card style={{ borderColor: t.accent }}>
              <H right={h.agreement.disagreement ? <Pill small label="Perspectives disagree" color={t.warn} /> : null}>Consensus ({h.horizon_sessions} sessions)</H>
              <View style={{ flexDirection: 'row' }}>
                <View style={{ flex: 1 }}><T faint size={11}>Low (10%)</T><T size={15} color={t.down}>{inr(h.consensus.low)}</T></View>
                <View style={{ flex: 1 }}><T faint size={11}>Median</T><T size={17} bold>{inr(h.consensus.median)}</T></View>
                <View style={{ flex: 1 }}><T faint size={11}>High (90%)</T><T size={15} color={t.up}>{inr(h.consensus.high)}</T></View>
              </View>
              <T size={12.5} mute style={{ marginTop: 6 }}>{h.consensus.skilled_perspectives.length
                ? `Built from: ${h.consensus.skilled_perspectives.map(k => h.perspectives[k].label).join(', ')} (they beat "no change" in testing).`
                : 'No perspective beat a simple "no change" forecast in out-of-sample testing for this stock and horizon, so the consensus is no change, with the statistical volatility range.'}</T>
              <T faint size={11} style={{ marginTop: 4 }}>Up: {h.agreement.up.map(k => h.perspectives[k].label.split(' (')[0]).join(', ') || '—'} · Down: {h.agreement.down.map(k => h.perspectives[k].label.split(' (')[0]).join(', ') || '—'} · Flat: {h.agreement.flat.map(k => h.perspectives[k].label.split(' (')[0]).join(', ') || '—'}</T>
            </Card>

            <Card>
              <H>All perspectives on one scale</H>
              <RangeChart d={d} h={h} />
            </Card>

            {VIEW_ORDER.map(k => <PerspectiveCard key={k} id={k} v={h.perspectives[k]} price={d.current_price} />)}

            <Card>
              <H right={<Pill small label={d.market_beta.status} />}>{d.market_beta.label}</H>
              {d.market_beta.scenarios_20_sessions ? <>
                <T mute size={12.5}>Beta {d.market_beta.beta_1y} vs NIFTY 50 over 1 year. If NIFTY moves over the next 20 sessions:</T>
                {d.market_beta.scenarios_20_sessions.map(sc => (
                  <Row key={sc.nifty_move_pct}><T style={{ width: 90 }} size={13}>NIFTY {sc.nifty_move_pct > 0 ? '+' : ''}{sc.nifty_move_pct}%</T>
                    <T size={13} bold color={sc.stock_expected_pct >= 0 ? t.up : t.down} style={{ width: 70 }}>{sc.stock_expected_pct > 0 ? '+' : ''}{sc.stock_expected_pct}%</T>
                    <T faint size={12}>range {sc.stock_range_pct[0]}% to {sc.stock_range_pct[1]}% → {inr(d.current_price * (1 + sc.stock_range_pct[0] / 100), 0)}–{inr(d.current_price * (1 + sc.stock_range_pct[1] / 100), 0)}</T></Row>))}
                <T faint size={11} style={{ marginTop: 4 }}>{d.market_beta.note}</T>
              </> : <T mute size={13}>{d.market_beta.reason}</T>}
            </Card>

            <Card>
              <H right={<Pill small label={d.technical.status} />}>{d.technical.label}</H>
              {d.technical.atr_channel_20_sessions ? <>
                <Grid>
                  <KV label="ATR channel (20 sessions)" value={`${inr(d.technical.atr_channel_20_sessions[0], 0)} – ${inr(d.technical.atr_channel_20_sessions[1], 0)}`} />
                  <KV label="Trend short/med/long" value={d.technical.trend ? Object.values(d.technical.trend).join(' / ') : '—'} />
                  <KV label="Nearest support" value={d.technical.supports?.[0] ? `${inr(d.technical.supports[0].level, 0)} (${d.technical.supports[0].touches}×)` : '—'} color={t.up} />
                  <KV label="Nearest resistance" value={d.technical.resistances?.[0] ? `${inr(d.technical.resistances[0].level, 0)} (${d.technical.resistances[0].touches}×)` : '—'} color={t.down} />
                </Grid>
                <T faint size={11}>{d.technical.note}</T>
              </> : <T mute size={13}>{d.technical.reason}</T>}
            </Card>

            {[d.fundamental, d.news_sentiment].map(x => (
              <Card key={x.label}><H right={<Pill small label={x.status} color={x.status === 'unavailable' ? t.warn : t.mute} />}>{x.label}</H>
                <T mute size={13}>{'implied_return_pct' in x && x.implied_return_pct != null ? `Analyst mean target ${inr((x as any).analyst_target_mean)} (${(x as any).implied_return_pct}% vs price, ${(x as any).analyst_count} analysts). ${(x as any).note}` : x.reason}</T></Card>))}

            <Card>
              <H>How these predictions are made</H>
              <T mute size={12.5}>Each perspective is a separate numerical model, re-tested on past data it never saw: an expanding window with a purge gap, about 300 test points per horizon. A perspective counts towards the consensus only if it beat a "no change" forecast by more than 1% <Text style={{ fontWeight: '700' }}>and</Text> passed a significance test (Diebold-Mariano, p &lt; 0.05) with at least 30 independent periods. Price ranges come from each model's own past errors, so a model that was often wrong shows a wide range. No AI model generates any of these numbers.</T>
              <Btn small kind="ghost" title="Open multi-agent research" style={{ marginTop: 8, alignSelf: 'flex-start' }} onPress={() => router.push({ pathname: '/research/[symbol]', params: { symbol } })} />
            </Card>
          </> : null}
        <Disclaimer />
      </Screen>
    </>
  );
}

function PerspectiveCard({ id, v, price }: { id: string; v: PerspectiveView; price: number }) {
  const t = useTheme();
  const val = v.validation;
  const statistical = id === 'statistical';
  return (
    <Card style={{ borderColor: v.beats_baseline ? t.up : t.line }}>
      <H right={statistical ? <Pill small label="benchmark" /> : <Pill small label={v.beats_baseline ? 'earns weight' : 'no proven edge'} color={v.beats_baseline ? t.up : t.mute} />}>{v.label}</H>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ flex: 1 }}><T faint size={11}>Low</T><T size={13} color={t.down}>{inr(v.low, 0)}</T></View>
        <View style={{ flex: 1 }}><T faint size={11}>Median</T><T size={14} bold>{inr(v.median, 0)}</T></View>
        <View style={{ flex: 1 }}><T faint size={11}>High</T><T size={13} color={t.up}>{inr(v.high, 0)}</T></View>
        <View style={{ width: 64, alignItems: 'flex-end' }}><T faint size={11}>Move</T><T size={13} color={v.direction === 'up' ? t.up : v.direction === 'down' ? t.down : t.mute}>{v.expected_return_pct > 0 ? '+' : ''}{v.expected_return_pct}%</T></View>
      </View>
      <T faint size={11} style={{ marginTop: 6 }}>
        Track record: avg error {val.mae_pct}% vs "no change" {val.random_walk_mae_pct}% → {statistical ? 'benchmark' : `${val.skill_vs_random_walk_pct > 0 ? '+' : ''}${val.skill_vs_random_walk_pct}% skill`}
        {val.dm_p_value != null ? ` · p=${val.dm_p_value}` : ''}{val.direction_hit_rate != null ? ` · direction right ${Math.round(val.direction_hit_rate * 100)}%` : ''} · {val.tests} tests, {val.independent_periods} independent periods
      </T>
    </Card>
  );
}

function RangeChart({ d, h }: { d: PerspectivePrediction; h: PerspectivePrediction['horizons'][number] }) {
  const t = useTheme();
  const [w, setW] = useState(320);
  const rows = [...VIEW_ORDER.map(k => ({ ...h.perspectives[k], key: k, label: h.perspectives[k].label.split(' (')[0], good: h.perspectives[k].beats_baseline })),
    { key: 'consensus', label: 'Consensus', ...h.consensus, good: true }];
  const lo = Math.min(...rows.map(r => r.low), d.current_price), hi = Math.max(...rows.map(r => r.high), d.current_price);
  const left = 110, right = 10, rowH = 30;
  const x = (v: number) => left + ((v - lo) / ((hi - lo) || 1)) * (w - left - right);
  return (
    <View onLayout={e => setW(e.nativeEvent.layout.width)}>
      <Svg width={w} height={rows.length * rowH + 24}>
        <Line x1={x(d.current_price)} x2={x(d.current_price)} y1={0} y2={rows.length * rowH} stroke={t.mute} strokeDasharray="4,3" />
        {rows.map((r, i) => {
          const y = i * rowH + rowH / 2, col = r.key === 'consensus' ? t.accent : r.good ? t.up : t.faint;
          return (<React.Fragment key={r.key}>
            <SvgText x={0} y={y + 4} fill={t.text} fontSize={11}>{r.label}</SvgText>
            <Rect x={x(r.low)} y={y - 5} width={Math.max(2, x(r.high) - x(r.low))} height={10} rx={5} fill={col} opacity={0.35} />
            <Circle cx={x(r.median)} cy={y} r={5} fill={col} />
          </React.Fragment>);
        })}
        <SvgText x={left} y={rows.length * rowH + 16} fill={t.faint} fontSize={10}>{inr(lo, 0)}</SvgText>
        <SvgText x={x(d.current_price)} y={rows.length * rowH + 16} fill={t.mute} fontSize={10} textAnchor="middle">{`now ${inr(d.current_price, 0)}`}</SvgText>
        <SvgText x={w - right} y={rows.length * rowH + 16} fill={t.faint} fontSize={10} textAnchor="end">{inr(hi, 0)}</SvgText>
      </Svg>
      <T faint size={11}>Bars show each perspective's 10–90% range and dots its median. Green perspectives earned weight in testing; grey ones did not.</T>
    </View>
  );
}
