import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { analyzeStock } from '../agents/chief';
import { market } from '../data';
import { displaySymbol } from '../data/universe';
import { Btn, Card, Disclaimer, H, Input, Row, Screen, SignalBadge, SkeletonCard, T } from '../ui/components';
import { LineChart, PALETTE } from '../ui/charts';
import { useTheme } from '../ui/theme';
import { crore, inr, num, ratioPct } from '../lib/format';

export default function Compare() {
  const t = useTheme();
  const p = useLocalSearchParams<{ symbols?: string }>();
  const [syms, setSyms] = useState<string[]>((p.symbols ?? 'HDFCBANK.NS,ICICIBANK.NS').split(',').filter(Boolean).slice(0, 4));
  const [q, setQ] = useState('');
  const search = useQuery({ queryKey: ['search', q], queryFn: () => market().search(q), enabled: q.length >= 2 });
  const data = useQuery({ queryKey: ['cmp', syms.join(',')], enabled: syms.length > 0, queryFn: async () => { const out = []; for (const s of syms) out.push(await analyzeStock(s, { withML: false })); return out; } });
  const rows: [string, (d: Awaited<ReturnType<typeof analyzeStock>>) => string][] = [
    ['Price', d => inr(d.quote?.price)], ['Day change', d => `${(d.quote?.changePct ?? 0).toFixed(2)}%`], ['Market cap', d => crore(d.quote?.marketCap ?? d.fundamentals?.marketCap)],
    ['P/E', d => num(d.quote?.pe ?? d.fundamentals?.pe)], ['P/B', d => num(d.quote?.pb ?? d.fundamentals?.pb)], ['ROE', d => ratioPct(d.fundamentals?.roe)],
    ['Revenue growth', d => ratioPct(d.fundamentals?.revenueGrowth)], ['Earnings growth', d => ratioPct(d.fundamentals?.earningsGrowth)], ['Net margin', d => ratioPct(d.fundamentals?.profitMargin)],
    ['Debt / equity', d => d.fundamentals?.debtToEquity != null ? (d.fundamentals.debtToEquity / 100).toFixed(2) : '—'], ['Dividend yield', d => num(d.quote?.dividendYield ?? d.fundamentals?.dividendYield)],
    ['Trend', d => d.technical.data?.trend ?? '—'], ['RSI', d => num(d.technical.data?.rsi, 0)], ['Volatility (1Y)', d => d.risk.data ? `${(d.risk.data.annualVol * 100).toFixed(0)}%` : '—'],
    ['Beta', d => num(d.risk.data?.beta)], ['Max drawdown (1Y)', d => d.risk.data ? `${(d.risk.data.maxDrawdown1y * 100).toFixed(0)}%` : '—'], ['Fundamentals', d => d.fundamental.data?.strength ?? '—'], ['Valuation', d => d.fundamental.data?.valuation ?? '—'],
  ];
  return (
    <Screen>
      <Card>
        <H>Stocks (up to 4)</H>
        {syms.map(s => <Row key={s}><T bold style={{ flex: 1 }}>{displaySymbol(s)}</T><Btn small kind="danger" title="Remove" onPress={() => setSyms(syms.filter(x => x !== s))} /></Row>)}
        {syms.length < 4 ? <><Input placeholder="Add a stock…" value={q} onChangeText={setQ} autoCapitalize="characters" />
          {q.length >= 2 ? (search.data ?? []).filter(x => x.exchange !== 'INDEX').slice(0, 6).map(x => <Row key={x.symbol} onPress={() => { if (!syms.includes(x.symbol)) setSyms([...syms, x.symbol]); setQ(''); }}><T style={{ flex: 1 }}>{displaySymbol(x.symbol)}</T><T mute size={12} numberOfLines={1}>{x.name}</T></Row>) : null}</> : null}
      </Card>
      {data.isLoading ? <SkeletonCard lines={8} /> : data.data ? <>
        <Card>
          <H>1-year performance (rebased to 100)</H>
          <LineChart format={v => v.toFixed(0)} series={data.data.filter(d => d.daily?.candles.length).map((d, i) => { const c = d.daily!.candles.slice(-252); return { label: displaySymbol(d.symbol), color: PALETTE[i], values: c.map(x => ({ t: x.t, v: (x.c / c[0].c) * 100 })) }; })} />
        </Card>
        <Card>
          <ScrollView horizontal>
            <View>
              <View style={{ flexDirection: 'row', paddingBottom: 6 }}><T style={{ width: 130 }} faint size={12}>Metric</T>{data.data.map((d, i) => <T key={d.symbol} bold size={13} color={PALETTE[i]} style={{ width: 110 }}>{displaySymbol(d.symbol)}</T>)}</View>
              <View style={{ flexDirection: 'row', paddingVertical: 6 }}><T style={{ width: 130 }} faint size={12}>Research signal</T>{data.data.map(d => <View key={d.symbol} style={{ width: 110 }}><SignalBadge type={d.signal.data?.type} size="sm" /></View>)}</View>
              {rows.map(([label, f]) => <View key={label} style={{ flexDirection: 'row', paddingVertical: 6, borderTopWidth: 1, borderTopColor: t.line }}><T style={{ width: 130 }} mute size={12.5}>{label}</T>{data.data!.map(d => <T key={d.symbol} size={13} style={{ width: 110 }}>{f(d)}</T>)}</View>)}
            </View>
          </ScrollView>
        </Card>
      </> : null}
      <Disclaimer />
    </Screen>
  );
}
