import '../alerts/background'; // defines the background task in global scope
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useTheme } from '../ui/theme';
import { useActivity, useSettings } from '../store';
import { onAgentRun } from '../agents/core';
import { setupNotifications } from '../alerts/engine';
import { registerAlertTask } from '../alerts/background';
import { Btn, Card, Screen, T } from '../ui/components';

const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 60_000, refetchOnWindowFocus: false } } });

function Consent() {
  const t = useTheme();
  const set = useSettings(s => s.set);
  return (
    <Screen>
      <View style={{ height: 60 }} />
      <T size={30} bold="heavy">MarketMind AI</T>
      <T mute style={{ marginBottom: 18 }}>Indian stock market intelligence</T>
      <Card>
        <T bold style={{ marginBottom: 6 }}>Before you start</T>
        {[
          'MarketMind is a research and education tool for your personal use. It is not a SEBI-registered investment adviser or research analyst, and nothing in it is personalised investment advice.',
          'Buy/sell signals and price predictions are probabilistic model outputs. They are often wrong. Each one shows its evidence, confidence and historical accuracy.',
          'Prices come from a free, unofficial data source and are delayed (~15 minutes or end-of-day). They are never live exchange prices.',
          'Your portfolio and watchlists stay on this phone. The AI advisor runs on your own MarketMind server (Google Gemini). Your question goes there only when you use it, and holdings only if you choose to share them.',
          'The app never places trades.',
        ].map((x, i) => <T key={i} size={13.5} mute style={{ marginBottom: 8 }}>• {x}</T>)}
      </Card>
      <Btn title="I understand — continue" onPress={() => set({ consentAccepted: true })} />
      <View style={{ height: 8, backgroundColor: t.bg }} />
    </Screen>
  );
}

export default function Root() {
  const t = useTheme();
  const consent = useSettings(s => s.consentAccepted);
  const [hydrated, setHydrated] = useState(useSettings.persist.hasHydrated());
  useEffect(() => useSettings.persist.onFinishHydration(() => setHydrated(true)), []);
  useEffect(() => onAgentRun(o => useActivity.getState().add({ agent: o.agent, subject: o.subject, ok: o.ok, ms: o.ms, at: o.at, error: o.error })), []);
  useEffect(() => {
    if (!consent) return;
    setupNotifications().catch(() => undefined);
    registerAlertTask().catch(() => undefined);
    const sub = Notifications.addNotificationResponseReceivedListener(r => {
      const s = (r.notification.request.content.data as any)?.symbol;
      if (s && s !== '^NSEI') router.push({ pathname: '/stock/[symbol]', params: { symbol: s } }); else router.push('/alerts');
    });
    return () => sub.remove();
  }, [consent]);

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={qc}>
        <StatusBar style={t.mode === 'light' ? 'dark' : 'light'} />
        <View style={{ flex: 1, backgroundColor: t.bg }}>
          {!hydrated ? null : !consent ? <Consent /> : (
            <Stack screenOptions={{ headerStyle: { backgroundColor: t.bg }, headerTintColor: t.text, headerTitleStyle: { fontWeight: '700' }, contentStyle: { backgroundColor: t.bg }, headerShadowVisible: false }}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="stock/[symbol]" options={{ title: '' }} />
              <Stack.Screen name="research/[symbol]" options={{ title: 'Agent research' }} />
              <Stack.Screen name="predict/[symbol]" options={{ title: 'Predictions' }} />
              <Stack.Screen name="compare" options={{ title: 'Compare stocks' }} />
              <Stack.Screen name="backtest" options={{ title: 'Strategy backtest' }} />
              <Stack.Screen name="alerts" options={{ title: 'Alerts & notifications' }} />
              <Stack.Screen name="settings" options={{ title: 'Settings' }} />
              <Stack.Screen name="predictions" options={{ title: 'Prediction history' }} />
              <Stack.Screen name="agents" options={{ title: 'Agent activity' }} />
              <Stack.Screen name="scanner" options={{ title: 'Opportunity scanner' }} />
              <Stack.Screen name="market-intel" options={{ title: 'Market intelligence' }} />
              <Stack.Screen name="scan" options={{ title: 'Advanced scanner' }} />
              <Stack.Screen name="quant-lab" options={{ title: 'Quant lab' }} />
              <Stack.Screen name="txn" options={{ title: 'Add transaction', presentation: 'modal' }} />
            </Stack>
          )}
        </View>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
