import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { backend, BackendError } from '../ai/backend';
import { SECTORS, displaySymbol } from '../data/universe';
import { Btn, Card, Change, Disclaimer, Empty, ErrorCard, H, Input, Pill, Row, Screen, Segmented, SkeletonCard, T } from '../ui/components';
import { useTheme } from '../ui/theme';
import { inr } from '../lib/format';
import { useWatch } from '../store';

const KINDS = [
  { value: 'relative_strength', label: 'Relative strength' }, { value: 'breakouts', label: 'Breakouts' }, { value: 'breakdowns', label: 'Breakdowns' },
  { value: 'ma_crossover', label: 'MA crossover' }, { value: 'rsi_momentum', label: 'RSI momentum' }, { value: 'macd_confirmation', label: 'MACD confirm' },
  { value: 'volume_expansion', label: 'Volume surge' }, { value: 'trend_reversal', label: '200-DMA cross' }, { value: 'support_test', label: 'Support test' },
  { value: 'low_volatility', label: 'Low volatility' }, { value: 'risk', label: 'Risk' },
  { value: 'fundamental', label: 'Fundamental' }, { value: 'valuation', label: 'Valuation' }, { value: 'event', label: 'Events' },
];

export default function Scan() {
  const t = useTheme();
  const [kind, setKind] = useState('relative_strength');
  const [sector, setSector] = useState('All');
  const [cap, setCap] = useState<'All' | 'Large' | 'Mid'>('All');
  const [minAdv, setMinAdv] = useState('');
  const [page, setPage] = useState(1);
  const add = useWatch(s => s.add);
  const q = useQuery({
    queryKey: ['scan', kind, sector, cap, minAdv, page], retry: 0,
    queryFn: () => backend.scan(kind, { sector: sector === 'All' ? undefined : sector, cap: cap === 'All' ? undefined : cap, min_adv_cr: minAdv || undefined, page, page_size: 20 }),
  });
  const d = q.data;
  return (
    <Screen onRefresh={() => q.refetch()} refreshing={q.isRefetching}>
      <Segmented scroll value={kind} onChange={v => { setKind(v); setPage(1); }} options={KINDS} />
      <Segmented scroll value={sector} onChange={v => { setSector(v); setPage(1); }} options={[{ label: 'All sectors', value: 'All' }, ...SECTORS.map(s => ({ label: s, value: s }))]} />
      <Segmented value={cap} onChange={v => { setCap(v); setPage(1); }} options={[{ label: 'All caps', value: 'All' }, { label: 'Large', value: 'Large' }, { label: 'Mid', value: 'Mid' }]} />
      <Input label="Minimum average traded value (₹ crore/day)" keyboardType="decimal-pad" value={minAdv} onChangeText={v => { setMinAdv(v); setPage(1); }} placeholder="e.g. 10" />
      {q.isLoading ? <SkeletonCard lines={6} /> : q.error ? <ErrorCard error={q.error instanceof BackendError ? q.error.message : q.error} onRetry={() => q.refetch()} />
        : d.status === 'unavailable' ? <Card style={{ borderColor: t.warn }}><T bold>Scanner unavailable</T><T mute size={13} style={{ marginTop: 4 }}>{d.reason}</T></Card>
        : !d.results.length ? <Empty title="No matches" body={`No stock in the ${d.universe_size}-stock universe meets this scan right now (data as of ${d.data_as_of}).`} />
        : <Card>
          <H right={<T faint size={11.5}>{d.total} of {d.universe_size} · {d.data_as_of}</T>}>{KINDS.find(k => k.value === kind)?.label}</H>
          {d.results.map((r: any) => (
            <Row key={r.symbol} onPress={() => router.push({ pathname: '/stock/[symbol]', params: { symbol: r.symbol } })} style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1, paddingRight: 6 }}>
                <T bold size={14}>{displaySymbol(r.symbol)} <T faint size={11}>{r.sector} · {r.cap}</T></T>
                <T size={12.5} color={t.accent}>{r.reason}</T>
                <T faint size={11}>RSI {r.rsi14} · RS 3m {r.rs_3m_vs_nifty_pct ?? '—'} · vol {r.volatility_pct}% · {r.liquidity} liquidity{r.invalidation ? ` · invalidated by ${r.invalidation.toLowerCase()}` : ''}</T>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <T size={13.5}>{inr(r.price)}</T><Change value={r.change_1d_pct} size={11.5} />
                <Btn small kind="ghost" title="☆" onPress={() => add(r.symbol)} style={{ marginTop: 4, paddingVertical: 2 }} />
              </View>
            </Row>))}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
            <Btn small kind="ghost" title="← Prev" disabled={page <= 1} onPress={() => setPage(page - 1)} />
            <T faint size={12} style={{ alignSelf: 'center' }}>page {d.page}</T>
            <Btn small kind="ghost" title="Next →" disabled={page * d.page_size >= d.total} onPress={() => setPage(page + 1)} />
          </View>
          <T faint size={11} style={{ marginTop: 6 }}>{d.note}</T>
        </Card>}
      <Disclaimer />
    </Screen>
  );
}
