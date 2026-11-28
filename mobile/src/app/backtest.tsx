import React, { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { getDaily } from '../agents/market';
import { market } from '../data';
import { displaySymbol } from '../data/universe';
import { DEFAULT_PARAMS, STRATEGIES, runBacktest, type BacktestParams, type BacktestResult, type StrategyId } from '../backtest/engine';
import { Btn, Card, ChangeColorText, Grid, H, Input, KV, Row, Screen, Segmented, T } from '../ui/components';
import { LineChart } from '../ui/charts';
import { useTheme } from '../ui/theme';
import { inr } from '../lib/format';
import { fmtDate } from '../lib/time';

export default function Backtest() {
  const t = useTheme();
  const p = useLocalSearchParams<{ symbol?: string }>();
  const [symbol, setSymbol] = useState(p.symbol ?? 'RELIANCE.NS');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<{ symbol: string; name: string }[]>([]);
  const [prm, setPrm] = useState<BacktestParams>(DEFAULT_PARAMS);
  const [years, setYears] = useState<'1' | '2' | '3' | '5'>('3');
  const [stop, setStop] = useState(''); const [target, setTarget] = useState('');
  const [res, setRes] = useState<BacktestResult | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof BacktestParams, v: string) => setPrm({ ...prm, [k]: Number(v) || 0 });

  const run = async () => {
    setBusy(true); setErr(null);
    try {
      const d = await getDaily(symbol);
      const start = Date.now() - Number(years) * 365 * 86400_000;
      if (d.candles.length < 260) throw new Error('Not enough history for this stock.');
      setRes(runBacktest(d.candles, { ...prm, startTs: Math.max(start, d.candles[200].t), stopPct: Number(stop) || undefined, targetPct: Number(target) || undefined }));
    } catch (e: any) { setErr(e?.message ?? String(e)); } finally { setBusy(false); }
  };
  const doSearch = async (text: string) => { setQ(text); if (text.length >= 2) setHits((await market().search(text).catch(() => [])).filter(h => h.exchange !== 'INDEX').slice(0, 5)); else setHits([]); };

  return (
    <Screen>
      <Card>
        <H>Stock</H>
        <Row><T bold style={{ flex: 1 }}>{displaySymbol(symbol)}</T></Row>
        <Input placeholder="Change stock…" value={q} onChangeText={doSearch} autoCapitalize="characters" />
        {hits.map(h => <Row key={h.symbol} onPress={() => { setSymbol(h.symbol); setQ(''); setHits([]); setRes(null); }}><T style={{ flex: 1 }}>{displaySymbol(h.symbol)}</T><T mute size={12} numberOfLines={1}>{h.name}</T></Row>)}
      </Card>
      <Card>
        <H>Strategy</H>
        <Segmented scroll value={prm.strategy} onChange={(v: StrategyId) => setPrm({ ...prm, strategy: v })} options={STRATEGIES.map(s => ({ label: s.name, value: s.id }))} />
        <T mute size={12.5} style={{ marginBottom: 8 }}>{STRATEGIES.find(s => s.id === prm.strategy)?.desc}</T>
        {prm.strategy === 'sma_cross' ? <View style={{ flexDirection: 'row', gap: 8 }}><View style={{ flex: 1 }}><Input label="Fast SMA" keyboardType="number-pad" value={String(prm.fast)} onChangeText={v => set('fast', v)} /></View><View style={{ flex: 1 }}><Input label="Slow SMA" keyboardType="number-pad" value={String(prm.slow)} onChangeText={v => set('slow', v)} /></View></View> : null}
        {prm.strategy === 'rsi_revert' ? <View style={{ flexDirection: 'row', gap: 8 }}><View style={{ flex: 1 }}><Input label="Buy below RSI" keyboardType="number-pad" value={String(prm.rsiEntry)} onChangeText={v => set('rsiEntry', v)} /></View><View style={{ flex: 1 }}><Input label="Sell above RSI" keyboardType="number-pad" value={String(prm.rsiExit)} onChangeText={v => set('rsiExit', v)} /></View></View> : null}
        <T mute size={12} style={{ marginBottom: 4 }}>Period</T>
        <Segmented value={years} onChange={setYears} options={[{ label: '1Y', value: '1' }, { label: '2Y', value: '2' }, { label: '3Y', value: '3' }, { label: '5Y', value: '5' }]} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><Input label="Capital (₹)" keyboardType="number-pad" value={String(prm.capital)} onChangeText={v => set('capital', v)} /></View>
          <View style={{ flex: 1 }}><Input label="Costs per side (%)" keyboardType="decimal-pad" value={String(prm.costPct)} onChangeText={v => set('costPct', v)} /></View>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><Input label="Slippage (%)" keyboardType="decimal-pad" value={String(prm.slippagePct)} onChangeText={v => set('slippagePct', v)} /></View>
          <View style={{ flex: 1 }}><Input label="Stop-loss % (optional)" keyboardType="decimal-pad" value={stop} onChangeText={setStop} /></View>
          <View style={{ flex: 1 }}><Input label="Target % (optional)" keyboardType="decimal-pad" value={target} onChangeText={setTarget} /></View>
        </View>
        <Btn title="Run backtest" loading={busy} onPress={run} />
        {err ? <T color={t.down} size={13} style={{ marginTop: 8 }}>{err}</T> : null}
      </Card>
      {res ? <>
        <Card style={{ borderColor: t.warn }}><T size={12.5} color={t.warn}>Simulated historical results, not live performance. Past performance does not predict future returns. Signals act at the next day's open, and costs and slippage are included.</T></Card>
        <Card>
          <H>Results</H>
          <Grid>
            <KV label="Total return" value={<ChangeColorText value={res.totalReturn}>{res.totalReturn.toFixed(1)}%</ChangeColorText>} />
            <KV label="Buy & hold" value={<ChangeColorText value={res.buyHoldReturn}>{res.buyHoldReturn.toFixed(1)}%</ChangeColorText>} />
            <KV label="CAGR" value={`${res.cagr.toFixed(1)}%`} />
            <KV label="Max drawdown" value={`${res.maxDD.toFixed(1)}%`} color={t.down} />
            <KV label="Sharpe ratio" value={res.sharpe.toFixed(2)} />
            <KV label="Profit factor" value={isFinite(res.profitFactor) ? res.profitFactor.toFixed(2) : '∞'} />
            <KV label="Trades" value={String(res.trades.length)} />
            <KV label="Win rate" value={`${res.winRate.toFixed(0)}%`} />
            <KV label="Average profit" value={inr(res.avgWin, 0)} color={t.up} />
            <KV label="Average loss" value={inr(res.avgLoss, 0)} color={t.down} />
            <KV label="Time in market" value={`${res.exposure.toFixed(0)}%`} />
            <KV label="Total costs paid" value={inr(res.totalCosts, 0)} />
          </Grid>
        </Card>
        <Card>
          <H>Equity curve</H>
          <LineChart format={v => inr(v, 0)} series={[{ label: 'Strategy', color: t.accent, values: res.equity }, { label: 'Buy & hold', color: t.mute, values: res.buyHold }]} />
        </Card>
        <Card>
          <H>Trades</H>
          {res.trades.length ? [...res.trades].reverse().map((x, i) => (
            <Row key={i}><View style={{ flex: 1 }}><T size={13}>{fmtDate(x.entryT)} → {fmtDate(x.exitT)}</T><T faint size={11.5}>{x.qty} @ {inr(x.entry)} → {inr(x.exit)} · {x.reason}</T></View><ChangeColorText value={x.pnl} size={13}>{inr(x.pnl, 0)}</ChangeColorText></Row>
          )) : <T mute>No trades were triggered in this period.</T>}
        </Card>
      </> : null}
    </Screen>
  );
}
