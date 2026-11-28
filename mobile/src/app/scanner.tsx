import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { scanOpportunities, type Opportunity } from '../agents/market';
import { SECTORS, displaySymbol } from '../data/universe';
import { Btn, Card, Change, Disclaimer, H, Pill, Row, Screen, Segmented, T } from '../ui/components';
import { useTheme } from '../ui/theme';
import { inr } from '../lib/format';

const TAGS = ['All', 'Breakout', 'Strong uptrend', 'Volume surge', 'Oversold', 'Overbought', 'Breakdown'];

export default function Scanner() {
  const t = useTheme();
  const [res, setRes] = useState<Opportunity[] | null>(null);
  const [prog, setProg] = useState<[number, number] | null>(null);
  const [tag, setTag] = useState('All'); const [sector, setSector] = useState('All');
  const [at, setAt] = useState<number>();
  const run = async () => { setProg([0, 1]); try { setRes(await scanOpportunities((d, n) => setProg([d, n]))); setAt(Date.now()); } finally { setProg(null); } };
  const list = useMemo(() => (res ?? []).filter(o => (tag === 'All' || o.tags.includes(tag)) && (sector === 'All' || o.sector === sector)), [res, tag, sector]);
  return (
    <Screen>
      <Card>
        <H>Opportunity Discovery agent</H>
        <T mute size={13}>Runs the Technical Analysis agent on every stock in the reference universe. The ranking is trend + momentum + volume score, plus a bonus for confirmed breakouts. Every criterion is shown, and nothing is hidden.</T>
        <Btn title={prog ? `Scanning ${prog[0]}/${prog[1]}…` : res ? 'Scan again' : 'Run scan'} loading={!!prog} onPress={run} style={{ marginTop: 10 }} />
        {at ? <T faint size={11} style={{ marginTop: 6 }}>Scanned {new Date(at).toLocaleTimeString('en-IN')} on daily (end-of-day / delayed) data.</T> : null}
      </Card>
      {res ? <>
        <Segmented scroll value={tag} onChange={setTag} options={TAGS.map(x => ({ label: x, value: x }))} />
        <Segmented scroll value={sector} onChange={setSector} options={[{ label: 'All sectors', value: 'All' }, ...SECTORS.map(s => ({ label: s, value: s }))]} />
        <Card>
          <H right={<T faint size={11.5}>{list.length} results</T>}>Ranked setups</H>
          {list.map((o, i) => (
            <Row key={o.symbol} onPress={() => router.push({ pathname: '/stock/[symbol]', params: { symbol: o.symbol } })}>
              <T faint size={12} style={{ width: 24 }}>{i + 1}</T>
              <View style={{ flex: 1 }}>
                <T bold size={14}>{displaySymbol(o.symbol)} <T faint size={11.5}>{o.sector}</T></T>
                <T faint size={11.5}>{o.tech.trend} ({o.tech.trendStrength}) · RSI {o.tech.rsi?.toFixed(0)} · score {o.tech.score >= 0 ? '+' : ''}{o.tech.score.toFixed(2)}</T>
                {o.tags.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 3 }}>{o.tags.map(x => <Pill key={x} small label={x} color={/Breakdown|Overbought/.test(x) ? t.down : t.up} />)}</View> : null}
              </View>
              <View style={{ alignItems: 'flex-end' }}><T size={13.5}>{inr(o.price)}</T><Change value={o.changePct} size={12} /></View>
            </Row>
          ))}
        </Card>
      </> : null}
      <Disclaimer />
    </Screen>
  );
}
