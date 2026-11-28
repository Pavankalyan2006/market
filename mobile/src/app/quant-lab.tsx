import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { backend, BackendError } from '../ai/backend';
import { displaySymbol } from '../data/universe';
import { Btn, Card, ChangeColorText, Disclaimer, ErrorCard, Grid, H, Input, KV, Pill, Row, Screen, Segmented, SkeletonCard, T } from '../ui/components';
import { LineChart } from '../ui/charts';
import { useTheme } from '../ui/theme';
import { inr } from '../lib/format';

type Tab = 'health' | 'backtest';
const errMsg = (e: unknown) => (e instanceof BackendError ? e.message : String((e as any)?.message ?? e));

export default function QuantLab() {
  const [tab, setTab] = useState<Tab>('health');
  return (
    <Screen>
      <Segmented value={tab} onChange={setTab} options={[{ label: 'Model health', value: 'health' }, { label: 'Backtest lab', value: 'backtest' }]} />
      {tab === 'health' ? <Health /> : <BacktestLab />}
      <Disclaimer />
    </Screen>
  );
}

function Health() {
  const t = useTheme();
  const [src, setSrc] = useState<'replay' | 'live'>('replay');
  const q = useQuery({ queryKey: ['modelsHealth', src], queryFn: () => backend.modelsHealth(src), retry: 0 });
  if (q.isLoading) return <SkeletonCard lines={8} />;
  if (q.error) return <ErrorCard error={errMsg(q.error)} onRetry={() => q.refetch()} />;
  const d = q.data;
  const horizons = Array.from(new Set(d.rows.map((r: any) => r.horizon))).sort((a: any, b: any) => a - b) as number[];
  const sc = (s: string) => (s === 'ok' ? t.up : s === 'degraded' ? t.down : t.warn);
  return <>
    <Segmented value={src} onChange={setSrc} options={[{ label: 'Point-in-time replay', value: 'replay' }, { label: 'Live forecasts', value: 'live' }]} />
    <Card>
      <T mute size={12.5}>{src === 'replay' ? 'Forecasts re-made as of past dates using only data available on that date, then checked against what actually happened.' : 'Forecasts published by the app since launch, checked once their target date passes.'} {d.open_forecasts} forecasts still waiting for their outcome.</T>
    </Card>
    {!d.rows.length ? <Card><T mute>No resolved forecasts yet for this source.</T></Card> : horizons.map(h => (
      <Card key={h}>
        <H>{h}-session forecasts</H>
        {d.rows.filter((r: any) => r.horizon === h).sort((a: any, b: any) => a.mae_pct - b.mae_pct).map((r: any) => (
          <Row key={r.model} style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <T bold size={13}>{r.model}</T>
              <T faint size={11}>{r.n} forecasts on {r.symbols} stocks · avg error {r.mae_pct}% (benchmark {r.benchmark_mae_pct}%) · inside 80% band {Math.round(r.coverage_80 * 100)}%{r.direction_hit != null ? ` · direction right ${Math.round(r.direction_hit * 100)}% of ${r.direction_calls} calls` : r.direction_calls ? ` · ${r.direction_calls} directional calls (too few to score)` : ''}</T>
              {r.flags.map((f: string) => <T key={f} size={11} color={t.down}>⚠ {f}</T>)}
            </View>
            <Pill small label={r.status.replace('_', ' ')} color={sc(r.status)} />
          </Row>))}
      </Card>))}
    <Card>
      <H>Model registry</H>
      {d.registry.map((m: any) => <Row key={m.model_id}><View style={{ flex: 1 }}><T bold size={13}>{m.name}</T><T faint size={11}>{m.model_id} · {m.version} · {m.kind}{m.notes ? ` · ${m.notes}` : ''}</T></View></Row>)}
    </Card>
    <Card>
      <H>Evaluated but not deployed</H>
      {Object.entries(d.evaluated_not_deployed).map(([k, v]) => <T key={k} size={12.5} mute style={{ marginBottom: 4 }}>• <Text style={{ fontWeight: '700' }}>{k}</Text>: {String(v)}</T>)}
      <T faint size={11}>Thresholds: at least {d.thresholds.min_resolved} resolved forecasts, at least {d.thresholds.min_coverage_80 * 100}% inside the 80% band, and error no more than {Math.round((d.thresholds.max_mae_vs_benchmark - 1) * 100)}% worse than the benchmark.</T>
    </Card>
  </>;
}

const STRATS = [
  { value: 'relative_strength_rotation', label: 'RS rotation (universe)' }, { value: 'trend_following', label: 'Trend following' }, { value: 'sma_cross', label: 'SMA crossover' },
  { value: 'rsi_reversion', label: 'RSI mean reversion' }, { value: 'macd_momentum', label: 'MACD momentum' }, { value: 'breakout', label: 'Breakout' },
];

function BacktestLab() {
  const t = useTheme();
  const [strategy, setStrategy] = useState('trend_following');
  const [symbol, setSymbol] = useState('RELIANCE.NS');
  const [capital, setCapital] = useState('1000000');
  const [slip, setSlip] = useState('5');
  const [fast, setFast] = useState('20'); const [slow, setSlow] = useState('100');
  const [topN, setTopN] = useState('5');
  const [busy, setBusy] = useState<string | null>(null);
  const [res, setRes] = useState<any>(null); const [rob, setRob] = useState<any>(null); const [err, setErr] = useState<string | null>(null);
  const body = () => ({ strategy, symbol: symbol.includes('.') ? symbol.toUpperCase() : `${symbol.toUpperCase()}.NS`, capital: Number(capital), slippage_bps: Number(slip), fast: Number(fast), slow: Number(slow), top_n: Number(topN) });
  const run = async () => { setBusy('run'); setErr(null); setRob(null); try { setRes(await backend.backtest(body())); } catch (e) { setErr(errMsg(e)); } finally { setBusy(null); } };
  const robust = async () => {
    setBusy('rob'); setErr(null);
    const grid = strategy === 'relative_strength_rotation' ? { top_n: [3, 5, 10], lookback: [63, 126, 252] } : strategy === 'rsi_reversion' ? { rsi_entry: [25, 30, 35], rsi_exit: [50, 55, 65] } : { fast: [10, 20, 50], slow: [50, 100, 200] };
    try { setRob(await backend.robustness({ ...body(), grid })); } catch (e) { setErr(errMsg(e)); } finally { setBusy(null); }
  };
  const m = res?.metrics;
  return <>
    <Card>
      <H>Strategy</H>
      <Segmented scroll value={strategy} onChange={setStrategy} options={STRATS} />
      {strategy !== 'relative_strength_rotation' ? <Input label="Stock (NSE symbol)" value={symbol} onChangeText={setSymbol} autoCapitalize="characters" /> : <T mute size={12.5} style={{ marginBottom: 8 }}>Holds the top-N stocks of the 95-stock universe by 6-month return, rebalanced every 21 sessions, with a minimum liquidity of ₹5 crore/day.</T>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Input label="Capital (₹)" keyboardType="number-pad" value={capital} onChangeText={setCapital} /></View>
        <View style={{ flex: 1 }}><Input label="Slippage (bps)" keyboardType="decimal-pad" value={slip} onChangeText={setSlip} /></View>
      </View>
      {strategy === 'relative_strength_rotation' ? <Input label="Top N holdings" keyboardType="number-pad" value={topN} onChangeText={setTopN} />
        : ['sma_cross', 'trend_following'].includes(strategy) ? <View style={{ flexDirection: 'row', gap: 8 }}><View style={{ flex: 1 }}><Input label="Fast SMA" keyboardType="number-pad" value={fast} onChangeText={setFast} /></View><View style={{ flex: 1 }}><Input label="Slow SMA" keyboardType="number-pad" value={slow} onChangeText={setSlow} /></View></View> : null}
      <T faint size={11} style={{ marginBottom: 8 }}>Indian delivery costs are included: STT 0.1%, stamp duty, exchange and SEBI fees, GST, and brokerage of 0.03% capped at ₹20. Fills at the next session's open.</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn title="Run backtest" loading={busy === 'run'} onPress={run} />
        <Btn title="Robustness test" kind="ghost" loading={busy === 'rob'} onPress={robust} />
      </View>
      {err ? <T color={t.down} size={13} style={{ marginTop: 8 }}>{err}</T> : null}
    </Card>
    {res ? <>
      <Card style={{ borderColor: t.warn }}>{res.limitations.map((l: string) => <T key={l} size={12} color={t.warn}>⚠ {l}</T>)}</Card>
      <Card>
        <H right={<T faint size={11}>{res.period[0]} → {res.period[1]}</T>}>Results</H>
        <Grid>
          <KV label="Total return" value={<ChangeColorText value={m.total_return_pct}>{m.total_return_pct}%</ChangeColorText>} />
          <KV label="NIFTY 50 (benchmark)" value={<ChangeColorText value={m.benchmark_return_pct}>{m.benchmark_return_pct}%</ChangeColorText>} />
          <KV label="CAGR" value={`${m.cagr_pct}%`} /><KV label="Excess vs benchmark" value={<ChangeColorText value={m.excess_return_pct}>{m.excess_return_pct}%</ChangeColorText>} />
          <KV label="Max drawdown" value={`${m.max_drawdown_pct}%`} color={t.down} /><KV label="Volatility" value={`${m.volatility_pct}%`} />
          <KV label="Sharpe / Sortino" value={`${m.sharpe ?? '—'} / ${m.sortino ?? '—'}`} /><KV label="Calmar" value={String(m.calmar ?? '—')} />
          <KV label="Trades · win rate" value={`${m.trades} · ${m.win_rate_pct ?? '—'}%`} /><KV label="Profit factor" value={String(m.profit_factor ?? '—')} />
          <KV label="Avg win / loss" value={`${inr(m.avg_win_inr, 0)} / ${inr(m.avg_loss_inr, 0)}`} /><KV label="Avg holding" value={`${m.avg_holding_days ?? '—'} days`} />
          <KV label="Exposure" value={`${m.exposure_pct}%`} /><KV label="Turnover" value={`${m.turnover_x_per_year}× / yr`} />
          <KV label="Total costs" value={inr(res.total_costs_inr, 0)} />
        </Grid>
      </Card>
      <Card>
        <H>Equity vs NIFTY 50</H>
        <LineChart format={v => inr(v, 0)} series={[{ label: 'Strategy', color: t.accent, values: res.equity_curve.map((x: any) => ({ t: Date.parse(x.date), v: x.value })) },
          ...(res.benchmark_curve ? [{ label: 'NIFTY 50', color: t.mute, values: res.benchmark_curve.map((x: any) => ({ t: Date.parse(x.date), v: x.value })) }] : [])]} />
        <H style={{ marginTop: 10 }}>Drawdown</H>
        <LineChart height={110} format={v => `${v.toFixed(0)}%`} series={[{ label: 'Drawdown', color: t.down, values: res.drawdown_curve.map((x: any) => ({ t: Date.parse(x.date), v: x.dd_pct })) }]} />
      </Card>
      <Card>
        <H>Yearly returns</H>
        {Object.entries(m.yearly_returns_pct).map(([y, v]: [string, any]) => <Row key={y}><T style={{ flex: 1 }}>{y}</T><ChangeColorText value={v}>{v > 0 ? '+' : ''}{v}%</ChangeColorText></Row>)}
      </Card>
      <Card>
        <H right={<T faint size={11}>last {Math.min(res.trade_log.length, 15)}</T>}>Trades</H>
        {res.trade_log.slice(-15).reverse().map((x: any, i: number) => <Row key={i}><View style={{ flex: 1 }}><T size={12.5}>{x.symbol ? `${displaySymbol(x.symbol)} · ` : ''}{x.entry_date} → {x.exit_date}</T><T faint size={11}>{x.qty} @ {inr(x.entry)} → {inr(x.exit)} · {x.holding_days}d · {x.reason}</T></View><ChangeColorText value={x.pnl} size={12.5}>{inr(x.pnl, 0)}</ChangeColorText></Row>)}
      </Card>
    </> : null}
    {rob ? <Card>
      <H>Robustness (walk-forward)</H>
      <T mute size={12.5}>Parameters were chosen on data before {rob.split_date}, then tested on the period after it.</T>
      <Grid>
        <KV label="Chosen params" value={JSON.stringify(rob.selected_in_sample.params)} />
        <KV label="Sharpe in-sample → out-of-sample" value={`${rob.selected_in_sample.in_sample_sharpe} → ${rob.selected_out_of_sample_sharpe}`} color={rob.degradation > 0.3 ? t.down : undefined} />
        <KV label="OOS Sharpe, all params (median)" value={String(rob.oos_sharpe_median_all_params)} />
        <KV label="OOS Sharpe range" value={`${rob.oos_sharpe_range?.[0]} to ${rob.oos_sharpe_range?.[1]}`} />
      </Grid>
      <T bold size={12.5} style={{ marginTop: 6 }}>Cost sensitivity</T>
      {rob.cost_sensitivity.map((c: any) => <T key={c.cost_multiplier} size={12} mute>• {c.cost_multiplier}× costs → CAGR {c.cagr_pct}%, Sharpe {c.sharpe}</T>)}
      <T faint size={11} style={{ marginTop: 6 }}>{rob.reading}</T>
    </Card> : null}
  </>;
}
