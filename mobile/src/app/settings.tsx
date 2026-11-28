import React, { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { backend, cleanToken, DEFAULT_URL, deleteDeviceToken, getBackendUrl, hasDeviceToken, saveBackendUrl, saveDeviceToken, TokenStatus, verifyDeviceToken } from '../ai/backend';
import { listProviders, market } from '../data';
import { clearCache } from '../agents/market';
import { Btn, Card, Disclaimer, H, Input, Row, Screen, Segmented, T } from '../ui/components';
import { useTheme } from '../ui/theme';
import { useActivity, useAlerts, useChat, usePortfolio, usePredictions, useSettings, useWatch } from '../store';

export default function Settings() {
  const t = useTheme();
  const s = useSettings();
  const [token, setToken] = useState('');
  const [url, setUrl] = useState(DEFAULT_URL);
  const health = useQuery({ queryKey: ['backendHealth'], queryFn: backend.health, retry: 0 });
  const aiUsage = useQuery({ queryKey: ['aiUsage'], queryFn: backend.usage, retry: 0, enabled: s.backendLinked });
  const [tokenStatus, setTokenStatus] = useState<TokenStatus | 'checking'>('checking');
  // A token only counts as linked once the server has accepted it. If the server can't be reached we can't tell,
  // so keep the stored state rather than declaring the token wrong.
  const check = async () => {
    setTokenStatus('checking');
    const st = await verifyDeviceToken();
    setTokenStatus(st);
    s.set({ backendLinked: st === 'ok' || (st === 'unreachable' && (await hasDeviceToken())) });
  };
  useEffect(() => { getBackendUrl().then(setUrl); check(); }, []);
  const link = async () => { await saveBackendUrl(url || DEFAULT_URL); if (cleanToken(token)) await saveDeviceToken(token); setToken(''); await check(); health.refetch(); aiUsage.refetch(); };
  const unlink = async () => { await deleteDeviceToken(); s.set({ backendLinked: false }); setTokenStatus('missing'); };
  const tokenLine: Record<TokenStatus | 'checking', [string, string]> = {
    checking: ['● Checking device token…', t.mute],
    ok: ['● This phone is linked (server accepted the device token)', t.up],
    missing: ['● Not linked: paste MARKETMIND_DEVICE_TOKEN from backend/.env', t.warn],
    invalid: ['● Device token rejected by the server. Check it matches MARKETMIND_DEVICE_TOKEN in backend/.env and paste it again.', t.down],
    unreachable: ['● Token saved, but not checked: the server is not reachable', t.warn],
    server_unconfigured: ['● Server has no MARKETMIND_DEVICE_TOKEN set in backend/.env', t.warn],
  };
  const exportData = () => {
    const blob = JSON.stringify({ watchlists: useWatch.getState().lists, portfolio: usePortfolio.getState().txns, dividends: usePortfolio.getState().dividends, alertRules: useAlerts.getState().rules }, null, 1);
    Alert.alert('Your data (JSON)', blob.length > 3000 ? blob.slice(0, 3000) + '…' : blob);
  };
  const wipe = () => Alert.alert('Delete all MarketMind data?', 'Watchlists, portfolio, alerts, predictions, chat history and the server link will be permanently erased from this phone.', [{ text: 'Cancel' }, { text: 'Delete everything', style: 'destructive', onPress: async () => {
    usePortfolio.setState({ txns: [], dividends: [] }); useWatch.setState({ lists: [{ id: 'default', name: 'My Watchlist', symbols: [] }], activeId: 'default' });
    useAlerts.setState({ rules: [], history: [], lastState: {}, lastSignals: {} }); usePredictions.getState().clear(); useChat.getState().clear(); useActivity.getState().clear();
    await unlink(); clearCache(); s.set({ consentAccepted: false });
  } }]);
  return (
    <Screen>
      <Card>
        <H>Appearance</H>
        <Segmented value={s.theme} onChange={v => s.set({ theme: v })} options={[{ label: 'Dark', value: 'dark' }, { label: 'Light', value: 'light' }, { label: 'System', value: 'system' }]} />
      </Card>
      <Card>
        <H>AI (Google Gemini on your MarketMind server)</H>
        <T mute size={13}>All AI runs on your own MarketMind server. This phone never stores an AI provider key, only a device token that identifies it to your server (kept in the Android Keystore). For local use, start the backend on your PC and run: adb reverse tcp:8000 tcp:8000</T>
        <T size={13} style={{ marginTop: 8 }} color={health.data ? t.up : t.down}>{health.data ? `● Server reachable (v${health.data.version})` : health.isLoading ? '● Checking server…' : `● Server not reachable: ${(health.error as Error)?.message ?? ''}`}</T>
        {health.data ? <T size={13} color={health.data.gemini_configured ? t.up : t.warn}>{health.data.gemini_configured ? '● Gemini API key configured on server' : '● Server has no GEMINI_API_KEY yet (see docs/GEMINI_SETUP.md)'}</T> : null}
        <T size={13} style={{ marginBottom: 8 }} color={tokenLine[tokenStatus][1]}>{tokenLine[tokenStatus][0]}</T>
        <Input label="Server URL" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} />
        <Input label="Device token" placeholder={s.backendLinked ? '(saved; paste to replace)' : 'paste token'} value={token} onChangeText={setToken} secureTextEntry autoCapitalize="none" autoCorrect={false} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn title="Save & test" onPress={link} />
          {s.backendLinked ? <Btn title="Unlink" kind="danger" onPress={unlink} /> : null}
        </View>
        {aiUsage.data ? <T faint size={12} style={{ marginTop: 10 }}>Today: {aiUsage.data.requests} AI requests · {(aiUsage.data.input_tokens + aiUsage.data.output_tokens).toLocaleString('en-IN')} tokens · est. ${aiUsage.data.est_cost_usd.toFixed(4)} of ${aiUsage.data.daily_budget_usd.toFixed(2)} daily budget</T> : null}
      </Card>
      <Card>
        <H>Risk settings</H>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><Input label="Capital for sizing scenarios (₹)" keyboardType="number-pad" value={String(s.capital)} onChangeText={v => s.set({ capital: Number(v) || 0 })} /></View>
          <View style={{ flex: 1 }}><Input label="Max risk per trade (%)" keyboardType="decimal-pad" value={String(+(s.riskPerTrade * 100).toFixed(2))} onChangeText={v => s.set({ riskPerTrade: Math.min(5, Math.max(0.1, Number(v) || 1)) / 100 })} /></View>
        </View>
        <T faint size={11.5}>Capped at 5% per trade. The app never encourages taking more risk than this.</T>
      </Card>
      <Card>
        <H>Data source</H>
        {listProviders().map(p => <Row key={p.id}><View style={{ flex: 1 }}><T bold size={13.5}>{p.label}{p.id === market().id ? ' (active)' : ''}</T><T faint size={12}>{p.licenceNote}</T></View></Row>)}
        <T mute size={12.5} style={{ marginTop: 8 }}>For a licensed feed (NSE/BSE via an authorised vendor), add an adapter in src/data and switch it here. The rest of the app doesn't change.</T>
        <Btn small kind="ghost" title="Clear cached market data" style={{ marginTop: 8, alignSelf: 'flex-start' }} onPress={() => { clearCache(); Alert.alert('Cache cleared'); }} />
      </Card>
      <Card>
        <H>Privacy & your data</H>
        <T mute size={13}>Watchlists, portfolio, alerts, prediction log and chat history are stored on this phone. Market data requests go to the data provider. AI questions go to your own MarketMind server, which calls Google Gemini. Holdings are sent only when you switch on 'Share my holdings' for a question.</T>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <Btn small kind="ghost" title="View my data" onPress={exportData} />
          <Btn small kind="danger" title="Delete all data" onPress={wipe} />
        </View>
      </Card>
      <Card>
        <H>About</H>
        <T mute size={13}>MarketMind AI 1.0 (personal-use build). A research and decision-support tool, not a SEBI-registered investment adviser or research analyst. It never places trades.</T>
      </Card>
      <Disclaimer />
    </Screen>
  );
}
