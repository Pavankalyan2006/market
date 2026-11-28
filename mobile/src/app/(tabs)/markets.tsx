import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { market } from '../../data';
import { getQuotes, marketSnapshot } from '../../agents/market';
import { SECTORS, displaySymbol, universeBySymbol } from '../../data/universe';
import { Btn, Card, Change, Empty, ErrorCard, Freshness, H, Header, Input, Pill, Row, Screen, Segmented, SkeletonCard, T } from '../../ui/components';
import { useTheme } from '../../ui/theme';
import { crore, compact, inr } from '../../lib/format';
import { useWatch } from '../../store';
import type { Quote } from '../../data/types';

const open = (s: string) => router.push({ pathname: '/stock/[symbol]', params: { symbol: s } });

function Star({ symbol }: { symbol: string }) {
  const watched = useWatch(s => s.lists.some(l => l.symbols.includes(symbol)));
  const { add, remove, lists } = useWatch();
  return (
    <Pressable hitSlop={10} accessibilityLabel={watched ? 'Remove from watchlist' : 'Add to watchlist'}
      onPress={() => { if (watched) lists.forEach(l => l.symbols.includes(symbol) && remove(symbol, l.id)); else add(symbol); }} style={{ paddingHorizontal: 8 }}>
      <Text style={{ fontSize: 18, color: watched ? '#E8B931' : '#5B6578' }}>{watched ? '★' : '☆'}</Text>
    </Pressable>
  );
}

function QuoteRow({ q, extra }: { q: Quote; extra?: string }) {
  return (
    <Row onPress={() => open(q.symbol)}>
      <View style={{ flex: 1 }}>
        <T bold size={14}>{displaySymbol(q.symbol)} <T faint size={11}>{q.exchange}</T></T>
        <T faint size={11.5} numberOfLines={1}>{universeBySymbol[q.symbol]?.name ?? q.name}{extra ? ` · ${extra}` : ''}</T>
      </View>
      <View style={{ alignItems: 'flex-end', marginRight: 2 }}><T size={14}>{inr(q.price)}</T><Change value={q.changePct} size={12} /></View>
      <Star symbol={q.symbol} />
    </Row>
  );
}

type Sort = 'chg' | 'chgAsc' | 'mcap' | 'vol';

function Explore() {
  const t = useTheme();
  const [q, setQ] = useState(''); const [dq, setDq] = useState('');
  const [sector, setSector] = useState('All'); const [cap, setCap] = useState<'All' | 'Large' | 'Mid'>('All'); const [sort, setSort] = useState<Sort>('chg');
  useEffect(() => { const h = setTimeout(() => setDq(q.trim()), 350); return () => clearTimeout(h); }, [q]);
  const snap = useQuery({ queryKey: ['snapshot'], queryFn: marketSnapshot });
  const search = useQuery({ queryKey: ['search', dq], queryFn: () => market().search(dq), enabled: dq.length >= 2 });
  const searchQuotes = useQuery({ queryKey: ['searchQuotes', search.data?.map(s => s.symbol).join(',')], queryFn: () => getQuotes((search.data ?? []).filter(s => s.type === 'EQUITY' || s.type === 'INDEX' || s.type === 'ETF').map(s => s.symbol).slice(0, 12)), enabled: !!search.data?.length });

  const list = useMemo(() => {
    let l = (snap.data?.universe ?? []).filter(x => (sector === 'All' || universeBySymbol[x.symbol]?.sector === sector) && (cap === 'All' || universeBySymbol[x.symbol]?.cap === cap));
    l = [...l].sort((a, b) => sort === 'chg' ? b.changePct - a.changePct : sort === 'chgAsc' ? a.changePct - b.changePct : sort === 'mcap' ? (b.marketCap ?? 0) - (a.marketCap ?? 0) : (b.volume ?? 0) * b.price - (a.volume ?? 0) * a.price);
    return l;
  }, [snap.data, sector, cap, sort]);

  return (
    <>
      <Input placeholder="Search any NSE / BSE company or symbol" value={q} onChangeText={setQ} autoCapitalize="characters" autoCorrect={false} returnKeyType="search" />
      {dq.length >= 2 ? (
        <Card>
          <H>Search results</H>
          {search.isLoading ? <T mute>Searching…</T> : search.error ? <T mute>Search failed — check your connection.</T> : !(search.data?.length) ? <T mute>No NSE/BSE matches for “{dq}”.</T> :
            search.data.map(s => { const qq = searchQuotes.data?.find(x => x.symbol === s.symbol); return qq ? <QuoteRow key={s.symbol} q={qq} extra={s.type} /> : (
              <Row key={s.symbol} onPress={() => open(s.symbol)}><View style={{ flex: 1 }}><T bold size={14}>{displaySymbol(s.symbol)} <T faint size={11}>{s.exchange}</T></T><T faint size={11.5}>{s.name} · {s.type}</T></View><Star symbol={s.symbol} /></Row>); })}
        </Card>
      ) : null}
      <Segmented scroll value={sector} onChange={setSector} options={[{ label: 'All sectors', value: 'All' }, ...SECTORS.map(s => ({ label: s, value: s }))]} />
      <Segmented value={cap} onChange={setCap} options={[{ label: 'All caps', value: 'All' }, { label: 'Large', value: 'Large' }, { label: 'Mid', value: 'Mid' }]} />
      <Segmented value={sort} onChange={setSort} options={[{ label: 'Top ▲', value: 'chg' }, { label: 'Top ▼', value: 'chgAsc' }, { label: 'Mkt cap', value: 'mcap' }, { label: 'Value', value: 'vol' }]} />
      {snap.isLoading ? <SkeletonCard lines={6} /> : snap.error ? <ErrorCard error={snap.error} onRetry={() => snap.refetch()} /> : (
        <Card>
          <H right={<T faint size={11.5}>{list.length} stocks</T>}>Stock universe</H>
          <Freshness asOf={snap.data?.asOf} />
          {list.map(x => <QuoteRow key={x.symbol} q={x} extra={sort === 'mcap' ? crore(x.marketCap) : sort === 'vol' ? `Vol ${compact(x.volume)}` : universeBySymbol[x.symbol]?.sector} />)}
          <T faint size={11.5} style={{ marginTop: 8 }}>Reference universe of large and mid caps. Use search for any other NSE (.NS) or BSE (.BO) listed security, ETF or index.</T>
        </Card>
      )}
    </>
  );
}

function Watchlists() {
  const t = useTheme();
  const { lists, activeId, setActive, createList, deleteList, remove } = useWatch();
  const active = lists.find(l => l.id === activeId) ?? lists[0];
  const [name, setName] = useState('');
  const quotes = useQuery({ queryKey: ['wl', active?.symbols.join(',')], queryFn: () => getQuotes(active.symbols), enabled: !!active?.symbols.length, refetchInterval: 120_000 });
  return (
    <>
      <Segmented scroll value={active?.id ?? ''} onChange={setActive} options={lists.map(l => ({ label: `${l.name} (${l.symbols.length})`, value: l.id }))} />
      {active && !active.symbols.length ? <Empty title="This watchlist is empty" body="Tap ☆ next to any stock in Explore or on a stock page to add it." /> : null}
      {active?.symbols.length ? (
        <Card>
          <H right={<Btn small kind="ghost" title="Compare" onPress={() => router.push({ pathname: '/compare', params: { symbols: active.symbols.slice(0, 4).join(',') } })} />}>{active.name}</H>
          {quotes.isLoading ? <T mute>Loading…</T> : quotes.error ? <ErrorCard error={quotes.error} onRetry={() => quotes.refetch()} /> :
            active.symbols.map(s => { const q = quotes.data?.find(x => x.symbol === s); return (
              <Row key={s} onPress={() => open(s)}>
                <View style={{ flex: 1 }}><T bold size={14}>{displaySymbol(s)}</T><T faint size={11.5} numberOfLines={1}>{q?.name ?? ''}</T></View>
                <View style={{ alignItems: 'flex-end' }}><T size={14}>{inr(q?.price)}</T><Change value={q?.changePct} size={12} /></View>
                <Pressable hitSlop={10} onPress={() => remove(s, active.id)} style={{ paddingLeft: 12 }}><T faint size={16}>✕</T></Pressable>
              </Row>); })}
          <Freshness asOf={quotes.data?.[0]?.asOf} />
        </Card>
      ) : null}
      <Card>
        <H>New watchlist</H>
        <Input placeholder="Name, e.g. Banks to watch" value={name} onChangeText={setName} />
        <View style={{ flexDirection: 'row' }}>
          <Btn title="Create" small disabled={!name.trim()} onPress={() => { createList(name.trim()); setName(''); }} />
          {lists.length > 1 ? <Btn title={`Delete “${active?.name}”`} small kind="danger" style={{ marginLeft: 8 }} onPress={() => Alert.alert('Delete watchlist?', `“${active?.name}” will be removed from this phone.`, [{ text: 'Cancel' }, { text: 'Delete', style: 'destructive', onPress: () => deleteList(active.id) }])} /> : null}
        </View>
      </Card>
    </>
  );
}

export default function Markets() {
  const t = useTheme();
  const [tab, setTab] = useState<'explore' | 'watch'>('explore');
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Header title="Markets" subtitle="Explore NSE/BSE stocks and your watchlists" right={<Pill label="Delayed data" color={t.warn} bg={t.warnBg} small />} />
      <Screen>
        <Segmented value={tab} onChange={setTab} options={[{ label: 'Explore', value: 'explore' }, { label: 'Watchlists', value: 'watch' }]} />
        {tab === 'explore' ? <Explore /> : <Watchlists />}
      </Screen>
    </View>
  );
}
