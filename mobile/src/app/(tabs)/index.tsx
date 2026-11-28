import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useQuery } from '@tanstack/react-query';
import { marketNews, marketSnapshot } from '../../agents/market';
import { displaySymbol, universeBySymbol } from '../../data/universe';
import type { Quote } from '../../data/types';
import { Card, Change, Disclaimer, ErrorCard, Freshness, H, Header, Meter, Pill, Row, Screen, SkeletonCard, T } from '../../ui/components';
import { HBar } from '../../ui/charts';
import { useTheme } from '../../ui/theme';
import { compact, inr, num } from '../../lib/format';
import { marketSession, fmtDate } from '../../lib/time';
import { useAlerts } from '../../store';

const open = (s: string) => router.push({ pathname: '/stock/[symbol]', params: { symbol: s } });

function MoverList({ items, metric }: { items: Quote[]; metric?: 'value' }) {
  return <>{items.map(q => (
    <Row key={q.symbol} onPress={() => open(q.symbol)}>
      <View style={{ flex: 1 }}><T bold size={13.5}>{displaySymbol(q.symbol)}</T><T faint size={11.5} numberOfLines={1}>{universeBySymbol[q.symbol]?.name ?? q.name}</T></View>
      <View style={{ alignItems: 'flex-end' }}><T size={13.5}>{inr(q.price)}</T>{metric === 'value' ? <T faint size={11.5}>Vol {compact(q.volume)}</T> : <Change value={q.changePct} size={12} />}</View>
    </Row>
  ))}</>;
}

export default function Home() {
  const t = useTheme();
  const snap = useQuery({ queryKey: ['snapshot'], queryFn: marketSnapshot, refetchInterval: marketSession() === 'open' ? 120_000 : false });
  const news = useQuery({ queryKey: ['marketNews'], queryFn: marketNews });
  const unread = useAlerts(s => s.history.filter(h => !h.read).length);
  const m = snap.data;
  const session = marketSession();
  const sessionLabel = { open: 'Market open', 'pre-open': 'Pre-open session', closed: 'Market closed', weekend: 'Weekend — market closed' }[session];

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Header title="MarketMind" subtitle={`${sessionLabel} · NSE/BSE`} right={
        <View style={{ flexDirection: 'row' }}>
          <Pressable onPress={() => router.push('/alerts')} style={{ padding: 8 }} accessibilityLabel="Alerts">
            <Text style={{ fontSize: 20 }}>🔔</Text>
            {unread ? <View style={{ position: 'absolute', right: 4, top: 4, backgroundColor: t.down, borderRadius: 8, minWidth: 16, paddingHorizontal: 3 }}><Text style={{ color: '#fff', fontSize: 10, textAlign: 'center', fontWeight: '700' }}>{unread}</Text></View> : null}
          </Pressable>
          <Pressable onPress={() => router.push('/settings')} style={{ padding: 8 }} accessibilityLabel="Settings"><Text style={{ fontSize: 20 }}>⚙️</Text></Pressable>
        </View>
      } />
      <Screen onRefresh={() => { snap.refetch(); news.refetch(); }} refreshing={snap.isRefetching}>
        {snap.isLoading ? <><SkeletonCard lines={2} /><SkeletonCard /><SkeletonCard lines={5} /></> : snap.error ? <ErrorCard error={snap.error} onRetry={() => snap.refetch()} /> : m ? <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
            {m.indices.map(q => (
              <Pressable key={q.symbol} onPress={() => open(q.symbol)} style={{ backgroundColor: t.card, borderColor: t.line, borderWidth: 1, borderRadius: 14, padding: 12, marginRight: 8, minWidth: 140 }}>
                <T mute size={11.5} bold>{q.name}</T>
                <T bold size={17} style={{ marginVertical: 2 }}>{num(q.price)}</T>
                <Change value={q.changePct} size={12} />
              </Pressable>
            ))}
          </ScrollView>
          <Freshness asOf={m.asOf} source="Yahoo Finance (unofficial)" />
          <View style={{ height: 10 }} />

          <Card>
            <H right={<Pill label={m.sentimentLabel} color={m.sentimentScore > 0.1 ? t.up : m.sentimentScore < -0.1 ? t.down : t.warn} />}>Market sentiment</H>
            <Meter value={m.sentimentScore} />
            <View style={{ flexDirection: 'row', marginTop: 12, marginBottom: 6 }}>
              <View style={{ flex: m.breadth.adv || 1, height: 8, backgroundColor: t.up, borderTopLeftRadius: 4, borderBottomLeftRadius: 4 }} />
              <View style={{ flex: m.breadth.unch || 0.2, height: 8, backgroundColor: t.faint }} />
              <View style={{ flex: m.breadth.dec || 1, height: 8, backgroundColor: t.down, borderTopRightRadius: 4, borderBottomRightRadius: 4 }} />
            </View>
            <T size={12} mute>Breadth: {m.breadth.adv} advancing · {m.breadth.unch} unchanged · {m.breadth.dec} declining</T>
            <View style={{ marginTop: 8 }}>{m.sentimentReasons.map(r => <T key={r} size={12.5} mute>• {r}</T>)}</View>
          </Card>

          <Card>
            <H>AI market summary</H>
            <T size={13.5} style={{ lineHeight: 20 }}>
              {`NIFTY 50 is ${(m.indices.find(i => i.symbol === '^NSEI')?.changePct ?? 0) >= 0 ? 'up' : 'down'} ${Math.abs(m.indices.find(i => i.symbol === '^NSEI')?.changePct ?? 0).toFixed(2)}% with ${m.breadth.adv > m.breadth.dec ? 'more stocks rising than falling' : 'more stocks falling than rising'} (${m.breadth.adv}/${m.breadth.dec}). `}
              {m.sectors.length ? `${m.sectors[0].sector} leads (${m.sectors[0].avgChange >= 0 ? '+' : ''}${m.sectors[0].avgChange.toFixed(2)}%) while ${m.sectors[m.sectors.length - 1].sector} lags (${m.sectors[m.sectors.length - 1].avgChange.toFixed(2)}%). ` : ''}
              {m.vix != null ? `India VIX at ${m.vix.toFixed(1)} signals ${m.vix > 20 ? 'elevated' : m.vix < 13 ? 'low' : 'normal'} expected volatility. ` : ''}
              Overall tone: {m.sentimentLabel.toLowerCase()}.
            </T>
            <Pressable onPress={() => router.push('/advisor')}><T color={t.accent} size={13} bold style={{ marginTop: 8 }}>Ask the AI advisor for a deeper read →</T></Pressable>
          </Card>

          <Card>
            <H>Sector performance</H>
            {m.sectors.map(s => <HBar key={s.sector} label={s.sector} value={s.avgChange} max={Math.max(...m.sectors.map(x => Math.abs(x.avgChange)), 0.5)} right={`${s.avgChange >= 0 ? '+' : ''}${s.avgChange.toFixed(2)}%`} />)}
          </Card>

          <Card><H>Top gainers</H><MoverList items={m.gainers} /></Card>
          <Card><H>Top losers</H><MoverList items={m.losers} /></Card>
          <Card><H>Most active (by traded value)</H>{m.active.length ? <MoverList items={m.active} metric="value" /> : <T mute size={13}>Volume data not available from the provider right now.</T>}</Card>

          <Card>
            <H>Opportunities</H>
            <T mute size={13} style={{ marginBottom: 8 }}>Scan ~95 large and mid caps for breakouts, momentum and oversold setups, ranked on transparent technical criteria.</T>
            <Pressable onPress={() => router.push('/scanner')}><T color={t.accent} bold>Open opportunity scanner →</T></Pressable>
          </Card>

          <Card>
            <H>Upcoming results (next 3 weeks)</H>
            {m.upcoming.length ? m.upcoming.map(u => <Row key={u.symbol} onPress={() => open(u.symbol)}><T style={{ flex: 1 }} size={13.5}>{u.name}</T><T mute size={12.5}>{fmtDate(u.date)}</T></Row>) : <T mute size={13}>No results dates in the provider's calendar for the reference universe.</T>}
          </Card>
        </> : null}

        <Card>
          <H>Market news</H>
          {news.isLoading ? <T mute>Loading…</T> : news.error ? <T mute>News unavailable right now.</T> : (news.data?.items ?? []).slice(0, 10).map(n => (
            <Row key={n.id} onPress={() => WebBrowser.openBrowserAsync(n.link)}>
              <View style={{ flex: 1 }}>
                <T size={13.5} numberOfLines={3}><Text style={{ color: n.tone > 0 ? t.up : n.tone < 0 ? t.down : t.faint }}>● </Text>{n.title}</T>
                <T faint size={11.5}>{n.publisher} · {new Date(n.time).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{n.unverified ? ' · unverified wording' : ''}</T>
              </View>
            </Row>
          ))}
        </Card>
        <Disclaimer />
      </Screen>
    </View>
  );
}
