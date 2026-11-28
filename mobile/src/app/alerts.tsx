import React, { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { evaluateAlerts, type EvalSummary } from '../alerts/engine';
import { displaySymbol } from '../data/universe';
import { Btn, Card, Empty, H, Input, Pill, Row, Screen, Segmented, T } from '../ui/components';
import { useTheme } from '../ui/theme';
import { inr } from '../lib/format';
import { fmtDateTime } from '../lib/time';
import { useAlerts, type AlertRule } from '../store';

export default function Alerts() {
  const t = useTheme();
  const p = useLocalSearchParams<{ symbol?: string }>();
  const [tab, setTab] = useState<'inbox' | 'rules' | 'prefs'>(p.symbol ? 'rules' : 'inbox');
  const { history, rules, prefs, setPrefs, addRule, removeRule, toggleRule, markAllRead, clearHistory } = useAlerts();
  const [busy, setBusy] = useState(false); const [last, setLast] = useState<EvalSummary | null>(null);
  const [sym, setSym] = useState(p.symbol ?? ''); const [kind, setKind] = useState<AlertRule['kind']>('price_above'); const [level, setLevel] = useState('');
  useEffect(() => () => markAllRead(), [markAllRead]);
  const check = async () => { setBusy(true); try { setLast(await evaluateAlerts()); } finally { setBusy(false); } };
  const now = Date.now();
  const prColor = (p: string) => (p === 'high' ? t.down : p === 'normal' ? t.accent : t.mute);
  const num = (k: keyof typeof prefs, label: string) => <View style={{ flex: 1 }}><Input label={label} keyboardType="decimal-pad" value={String(prefs[k])} onChangeText={v => setPrefs({ [k]: Number(v) || 0 } as any)} /></View>;
  const sw = (k: keyof typeof prefs, label: string, sub?: string) => <Row><View style={{ flex: 1 }}><T size={14}>{label}</T>{sub ? <T faint size={11.5}>{sub}</T> : null}</View><Switch value={!!prefs[k]} onValueChange={v => setPrefs({ [k]: v } as any)} trackColor={{ true: t.accent }} /></Row>;
  return (
    <Screen>
      <Segmented value={tab} onChange={setTab} options={[{ label: `Inbox (${history.length})`, value: 'inbox' }, { label: `Price rules (${rules.length})`, value: 'rules' }, { label: 'Settings', value: 'prefs' }]} />
      {tab === 'inbox' ? <>
        <Card>
          <T mute size={13}>The alert agents check your watchlist, holdings and price rules every ~15 minutes in the background around market hours (Android decides the exact timing). You can also check now.</T>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <Btn title="Check now" loading={busy} onPress={check} />
            {history.length ? <Btn title="Clear history" kind="ghost" onPress={clearHistory} /> : null}
          </View>
          {last ? <T faint size={11.5} style={{ marginTop: 8 }}>Checked {last.checked} stocks · {last.fired} new alerts{last.errors.length ? ` · ${last.errors.length} errors` : ''}</T> : null}
        </Card>
        {!history.length ? <Empty title="No alerts yet" body="An alert fires only when a condition changes. The same unchanged condition never alerts twice." /> : history.map(h => (
          <Card key={h.id} onPress={() => h.symbol && h.symbol !== '^NSEI' ? router.push({ pathname: '/stock/[symbol]', params: { symbol: h.symbol } }) : undefined} style={{ opacity: h.expiresAt < now ? 0.55 : 1, borderColor: h.read ? t.line : prColor(h.priority) }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
              <Pill small label={`${h.kind.toUpperCase()} · ${h.priority}`} color={prColor(h.priority)} />
              <T faint size={11}>{fmtDateTime(h.at)}{h.expiresAt < now ? ' · expired' : ''}</T>
            </View>
            <T bold size={14}>{h.title}</T>
            <T mute size={12.5}>{h.body}</T>
          </Card>
        ))}
      </> : tab === 'rules' ? <>
        <Card>
          <H>New price rule</H>
          <Input label="Symbol (e.g. RELIANCE.NS)" value={sym} onChangeText={x => setSym(x.toUpperCase())} autoCapitalize="characters" />
          <Segmented value={kind} onChange={setKind} options={[{ label: 'Above', value: 'price_above' }, { label: 'Below', value: 'price_below' }, { label: 'Stop-loss', value: 'stop' }, { label: 'Target', value: 'target' }]} />
          <Input label="Price level (₹)" keyboardType="decimal-pad" value={level} onChangeText={setLevel} />
          <Btn title="Add rule" disabled={!sym || !(Number(level) > 0)} onPress={() => { addRule({ symbol: sym.includes('.') || sym.startsWith('^') ? sym : sym + '.NS', kind, level: Number(level) }); setLevel(''); }} />
        </Card>
        {rules.map(r => (
          <Card key={r.id}>
            <Row style={{ borderTopWidth: 0 }}>
              <View style={{ flex: 1 }}><T bold>{displaySymbol(r.symbol)} · {{ price_above: 'above', price_below: 'below', stop: 'stop-loss', target: 'target' }[r.kind]} {inr(r.level)}</T><T faint size={11.5}>Created {fmtDateTime(r.createdAt)}</T></View>
              <Switch value={r.active} onValueChange={() => toggleRule(r.id)} trackColor={{ true: t.accent }} />
              <Btn small kind="danger" title="Delete" onPress={() => removeRule(r.id)} style={{ marginLeft: 8 }} />
            </Row>
          </Card>
        ))}
      </> : <>
        <Card>
          <H>Alert types</H>
          {sw('enabled', 'Alerts enabled')}
          {sw('signals', 'Buy / sell research signals', 'Only when a stock changes into Potential Buy, Reduce or Exit')}
          {sw('technical', 'Breakouts, breakdowns, volume surges')}
          {sw('news', 'Significant company news & earnings')}
          {sw('market', 'Major market moves (NIFTY ±2%)')}
          {sw('portfolio', 'Portfolio risk warnings')}
        </Card>
        <Card>
          <H>Thresholds</H>
          <View style={{ flexDirection: 'row', gap: 8 }}>{num('minConfidence', 'Min signal confidence %')}{num('volumeMultiple', 'Volume surge (× avg)')}</View>
          <View style={{ flexDirection: 'row', gap: 8 }}>{num('moveThresholdPct', 'Big move (% day)')}{num('cooldownHours', 'Cooldown (hours)')}</View>
          <H>Quiet hours (IST)</H>
          <View style={{ flexDirection: 'row', gap: 8 }}>{num('quietStart', 'Start hour (0-23)')}{num('quietEnd', 'End hour (0-23)')}</View>
          <T faint size={11.5}>During quiet hours alerts are saved to the inbox without a sound or banner. Stop-loss alerts still notify.</T>
        </Card>
      </>}
    </Screen>
  );
}
