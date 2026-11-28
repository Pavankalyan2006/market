import React, { useMemo } from 'react';
import { Alert, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { getDaily, getQuotes } from '../../agents/market';
import { displaySymbol, universeBySymbol } from '../../data/universe';
import { maxDrawdown } from '../../agents/risk';
import { Btn, Card, ChangeColorText, Disclaimer, Empty, ErrorCard, Freshness, Grid, H, Header, KV, Pill, Row, Screen, SkeletonCard, T } from '../../ui/components';
import { Donut, LineChart, PALETTE } from '../../ui/charts';
import { useTheme } from '../../ui/theme';
import { inr, pct } from '../../lib/format';
import { fmtDate } from '../../lib/time';
import { computeHoldings, usePortfolio } from '../../store';

export default function Portfolio() {
  const t = useTheme();
  const { txns, dividends, removeTxn } = usePortfolio();
  const holdings = useMemo(() => computeHoldings(txns), [txns]);
  const open = holdings.filter(h => h.qty > 0);
  const syms = open.map(h => h.symbol);
  const quotes = useQuery({ queryKey: ['pfq', syms.join(',')], queryFn: () => getQuotes(syms), enabled: syms.length > 0, refetchInterval: 120_000 });
  // performance vs NIFTY: rebuild daily portfolio value from transactions
  const perf = useQuery({
    queryKey: ['pfperf', txns.map(x => x.id).join(',')], enabled: txns.length > 0, staleTime: 15 * 60_000,
    queryFn: async () => {
      const all = Array.from(new Set(txns.map(x => x.symbol)));
      const [nifty, ...series] = await Promise.all([getDaily('^NSEI'), ...all.map(s => getDaily(s))]);
      const start = Math.min(...txns.map(x => x.date));
      const days = nifty.candles.filter(c => c.t >= start - 86400_000);
      const key = (ts: number) => new Date(ts + 330 * 60_000).toISOString().slice(0, 10);
      const px = all.map((s, i) => new Map(series[i].candles.map(c => [key(c.t), c.c])));
      const lastPx = all.map(() => 0);
      const pts: { t: number; v: number; invested: number }[] = [];
      for (const d of days) {
        let v = 0, inv = 0;
        all.forEach((s, i) => {
          const p = px[i].get(key(d.t)); if (p) lastPx[i] = p;
          const h = computeHoldings(txns.filter(x => x.symbol === s && x.date <= d.t + 86400_000))[0];
          if (h?.qty) { v += h.qty * lastPx[i]; inv += h.invested; }
        });
        pts.push({ t: d.t, v, invested: inv });
      }
      const firstIdx = pts.findIndex(p => p.v > 0);
      const base = pts[firstIdx];
      const n0 = days[firstIdx]?.c;
      return {
        // money-weighted approximation: value / invested rebased to 100 vs NIFTY rebased to 100
        port: pts.slice(firstIdx).map(p => ({ t: p.t, v: p.invested ? (p.v / p.invested) * 100 : 100 })),
        nifty: days.slice(firstIdx).map(c => ({ t: c.t, v: (c.c / n0) * 100 })),
        mdd: maxDrawdown(pts.slice(firstIdx).map(p => (p.invested ? p.v / p.invested : 1))), since: base?.t,
      };
    },
  });

  const rows = open.map(h => { const q = quotes.data?.find(x => x.symbol === h.symbol); const value = q ? q.price * h.qty : undefined; return { ...h, q, value, pnl: value != null ? value - h.invested : undefined, day: q ? (q.price - q.prevClose) * h.qty : undefined }; });
  const invested = rows.reduce((s, r) => s + r.invested, 0);
  const value = rows.reduce((s, r) => s + (r.value ?? r.invested), 0);
  const day = rows.reduce((s, r) => s + (r.day ?? 0), 0);
  const realized = holdings.reduce((s, h) => s + h.realized, 0);
  const divs = dividends.reduce((s, d) => s + d.amount, 0);
  const bySector = new Map<string, number>();
  rows.forEach(r => { const s = universeBySymbol[r.symbol]?.sector ?? 'Other'; bySector.set(s, (bySector.get(s) ?? 0) + (r.value ?? r.invested)); });
  const sectorParts = [...bySector.entries()].sort((a, b) => b[1] - a[1]).map(([label, v], i) => ({ label, value: v, color: PALETTE[i % PALETTE.length] }));
  const stockParts = [...rows].sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).map((r, i) => ({ label: displaySymbol(r.symbol), value: r.value ?? r.invested, color: PALETTE[i % PALETTE.length] }));
  const top = stockParts[0] ? stockParts[0].value / (value || 1) : 0;
  const topSector = sectorParts[0] ? sectorParts[0].value / (value || 1) : 0;
  const warnings: string[] = [];
  if (top > 0.25) warnings.push(`Concentration: ${stockParts[0].label} is ${(top * 100).toFixed(0)}% of the portfolio (above 25%).`);
  if (topSector > 0.4) warnings.push(`Sector concentration: ${sectorParts[0].label} is ${(topSector * 100).toFixed(0)}% of the portfolio (above 40%).`);
  if (rows.length && rows.length < 5) warnings.push(`Only ${rows.length} holding${rows.length > 1 ? 's' : ''}: limited diversification.`);
  rows.filter(r => r.pnl != null && r.invested && r.pnl / r.invested < -0.15).forEach(r => warnings.push(`${displaySymbol(r.symbol)} is ${pct(((r.pnl as number) / r.invested) * 100)} below your average cost.`));

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Header title="Portfolio" subtitle="Manually recorded holdings · stored on this phone" right={<Btn small title="+ Trade" onPress={() => router.push('/txn')} />} />
      <Screen onRefresh={() => { quotes.refetch(); perf.refetch(); }} refreshing={quotes.isRefetching}>
        {!txns.length ? <Empty title="No holdings yet" body="Record your buy and sell transactions to track P&L, allocation and risk. Nothing connects to your broker, and the app never places orders." action={<Btn title="Add first transaction" onPress={() => router.push('/txn')} />} /> : <>
          <Card>
            <T mute size={12}>Current value</T>
            <T size={28} bold="heavy">{inr(value, 0)}</T>
            <Grid>
              <KV label="Invested" value={inr(invested, 0)} />
              <KV label="Unrealised P&L" value={<ChangeColorText value={value - invested}>{inr(value - invested, 0)} ({pct(invested ? ((value - invested) / invested) * 100 : 0)})</ChangeColorText>} />
              <KV label="Today" value={<ChangeColorText value={day}>{inr(day, 0)}</ChangeColorText>} />
              <KV label="Realised P&L" value={<ChangeColorText value={realized}>{inr(realized, 0)}</ChangeColorText>} />
              <KV label="Dividends recorded" value={inr(divs, 0)} />
              <KV label="Max drawdown (since start)" value={perf.data ? `${(perf.data.mdd * 100).toFixed(1)}%` : '—'} />
            </Grid>
            {quotes.data?.[0] ? <Freshness asOf={quotes.data[0].asOf} /> : null}
          </Card>
          {warnings.length ? <Card style={{ borderColor: t.warn }}><H>Risk warnings (Risk agent)</H>{warnings.map(w => <T key={w} size={13} color={t.warn}>⚠ {w}</T>)}<T faint size={11} style={{ marginTop: 6 }}>Research observations, not instructions. Rebalancing decisions are yours.</T></Card> : null}
          <Card>
            <H>Holdings</H>
            {quotes.isLoading ? <SkeletonCard lines={3} /> : quotes.error ? <ErrorCard error={quotes.error} onRetry={() => quotes.refetch()} /> : rows.map(r => (
              <Row key={r.symbol} onPress={() => router.push({ pathname: '/stock/[symbol]', params: { symbol: r.symbol } })}>
                <View style={{ flex: 1 }}><T bold size={14}>{displaySymbol(r.symbol)}</T><T faint size={11.5}>{r.qty} @ {inr(r.avgCost)} · LTP {inr(r.q?.price)}</T></View>
                <View style={{ alignItems: 'flex-end' }}><T size={14}>{inr(r.value, 0)}</T><ChangeColorText value={r.pnl} size={12}>{inr(r.pnl, 0)} ({pct(r.invested ? ((r.pnl ?? 0) / r.invested) * 100 : 0)})</ChangeColorText></View>
              </Row>
            ))}
          </Card>
          {stockParts.length ? <Card><H>Allocation by stock</H><Donut parts={stockParts} /></Card> : null}
          {sectorParts.length ? <Card><H>Allocation by sector</H><Donut parts={sectorParts} /></Card> : null}
          <Card>
            <H>Performance vs NIFTY 50</H>
            {perf.isLoading ? <T mute>Building history…</T> : perf.error ? <T mute>Could not build performance history right now.</T> : perf.data?.port.length ? <>
              <LineChart format={v => v.toFixed(0)} series={[{ label: 'Portfolio (value ÷ invested)', color: t.accent, values: perf.data.port }, { label: 'NIFTY 50', color: t.mute, values: perf.data.nifty }]} />
              <T faint size={11}>Both rebased to 100 at your first purchase ({perf.data.since ? fmtDate(perf.data.since) : '—'}). Portfolio line is value ÷ amount invested, so new purchases don't count as gains.</T>
            </> : <T mute>Not enough history yet.</T>}
          </Card>
          <Card>
            <H>Transactions</H>
            {[...txns].reverse().map(x => (
              <Row key={x.id}>
                <Pill small label={x.side} color={x.side === 'BUY' ? t.up : t.down} />
                <View style={{ flex: 1, marginLeft: 8 }}><T size={13.5}>{displaySymbol(x.symbol)} · {x.qty} @ {inr(x.price)}</T><T faint size={11.5}>{fmtDate(x.date)}{x.fees ? ` · fees ${inr(x.fees)}` : ''}</T></View>
                <Btn small kind="danger" title="Delete" onPress={() => Alert.alert('Delete transaction?', 'This cannot be undone.', [{ text: 'Cancel' }, { text: 'Delete', style: 'destructive', onPress: () => removeTxn(x.id) }])} />
              </Row>
            ))}
          </Card>
        </>}
        <Disclaimer />
      </Screen>
    </View>
  );
}
