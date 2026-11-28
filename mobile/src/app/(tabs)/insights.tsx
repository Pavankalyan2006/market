import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { analyzeStock } from '../../agents/chief';
import { AGENTS } from '../../agents/core';
import { displaySymbol } from '../../data/universe';
import { Card, Disclaimer, Empty, H, Header, Pill, Row, Screen, SignalBadge, SkeletonCard, T } from '../../ui/components';
import { useTheme } from '../../ui/theme';
import { inr } from '../../lib/format';
import { allWatched, useActivity, useAlerts, useWatch } from '../../store';

const open = (s: string) => router.push({ pathname: '/stock/[symbol]', params: { symbol: s } });

export default function Insights() {
  const t = useTheme();
  const lists = useWatch(s => s.lists);
  const syms = allWatched(lists).slice(0, 20);
  const signals = useQuery({
    queryKey: ['wlSignals', syms.join(',')], enabled: syms.length > 0, staleTime: 10 * 60_000,
    queryFn: async () => {
      const out = [];
      for (const s of syms) { const r = await analyzeStock(s, { withML: false }); out.push({ symbol: s, sig: r.signal.data, tech: r.technical.data, price: r.quote?.price ?? r.technical.data?.price }); }
      return out.sort((a, b) => (b.sig?.composite ?? -2) - (a.sig?.composite ?? -2));
    },
  });
  const activity = useActivity(s => s.items.slice(0, 6));
  const unread = useAlerts(s => s.history.filter(h => !h.read).length);
  const tools = [
    { title: 'Market intelligence', body: 'Regime, breadth, sector rotation, macro and data health (server, end of day)', to: '/market-intel' },
    { title: 'Advanced scanner', body: '11 technical scans across the 95-stock universe, with filters and reasons', to: '/scan' },
    { title: 'Quant lab', body: 'Forecast model health from point-in-time replay, plus server backtests with Indian costs and robustness tests', to: '/quant-lab' },
    { title: 'Prediction center', body: 'Multi-perspective price predictions with tested track records (Reliance)', to: '/predict/RELIANCE.NS' },
    { title: 'Agent research center', body: 'Server-side multi-agent research with audit and validated forecasts (Reliance)', to: '/research/RELIANCE.NS' },
    { title: 'Opportunity scanner', body: 'Rank ~95 large and mid caps by technical setup', to: '/scanner' },
    { title: 'Strategy backtest', body: 'Test strategies with costs and slippage', to: '/backtest' },
    { title: 'Compare stocks', body: 'Side-by-side metrics and performance', to: '/compare' },
    { title: 'Prediction history', body: 'Past predictions vs actual outcomes', to: '/predictions' },
    { title: `Alerts${unread ? ` (${unread} new)` : ''}`, body: 'Signals, price rules, notification settings', to: '/alerts' },
    { title: 'Agent activity', body: 'What each AI agent did and how long it took', to: '/agents' },
  ] as const;
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Header title="AI Insights" subtitle="Multi-agent research on your watchlist" />
      <Screen onRefresh={() => signals.refetch()} refreshing={signals.isRefetching}>
        <Card>
          <H right={<T faint size={11.5}>{syms.length} stocks</T>}>Watchlist signals</H>
          {!syms.length ? <Empty title="No stocks on your watchlist" body="Add stocks from Markets to see signals here." /> : signals.isLoading ? <><T faint size={12}>Running technical, fundamental, news, risk and signal agents…</T><SkeletonCard lines={4} /></> :
            (signals.data ?? []).map(x => (
              <Row key={x.symbol} onPress={() => open(x.symbol)}>
                <View style={{ flex: 1 }}>
                  <T bold size={14}>{displaySymbol(x.symbol)}</T>
                  <T faint size={11.5} numberOfLines={1}>{x.tech ? `${x.tech.trend} · RSI ${x.tech.rsi?.toFixed(0)}` : 'no data'}{x.sig?.type !== 'No trade' && x.sig ? ` · ${x.sig.confidence}% conf.` : ''}</T>
                </View>
                <View style={{ alignItems: 'flex-end' }}><SignalBadge type={x.sig?.type} size="sm" /><T faint size={11.5}>{inr(x.price)}</T></View>
              </Row>
            ))}
          <T faint size={11} style={{ marginTop: 8 }}>The list view skips the ML model for speed. Open a stock for the full analysis, including ML predictions.</T>
        </Card>
        {tools.map(x => <Card key={x.to} onPress={() => router.push(x.to as any)}><T bold>{x.title} →</T><T mute size={12.5}>{x.body}</T></Card>)}
        <Card>
          <H>The agent team</H>
          {Object.entries(AGENTS).map(([id, a]) => <Row key={id}><View style={{ flex: 1 }}><T bold size={13}>{a.name}</T><T faint size={11.5}>{a.role}</T></View></Row>)}
        </Card>
        {activity.length ? <Card onPress={() => router.push('/agents')}><H>Recent agent runs</H>{activity.map(a => <T key={a.id} size={12} mute>{a.ok ? '✓' : '✕'} {AGENTS[a.agent]?.name} · {displaySymbol(a.subject)} · {a.ms} ms</T>)}</Card> : null}
        <Disclaimer />
      </Screen>
    </View>
  );
}
