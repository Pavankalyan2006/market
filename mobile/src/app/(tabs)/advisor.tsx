import React, { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, Switch, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useQuery } from '@tanstack/react-query';
import { askAdvisor } from '../../ai/advisor';
import { backend, BackendError } from '../../ai/backend';
import { Btn, Card, Header, T } from '../../ui/components';
import { useTheme } from '../../ui/theme';
import { useChat, useSettings, type ChatMsg } from '../../store';

const SUGGESTIONS = [
  'Which large caps look technically strongest right now?', 'Why is Reliance moving today?', 'Give me a technical snapshot of TCS with sources',
  'Compare HDFC Bank and ICICI Bank', 'What changed in my portfolio today?', 'What should I monitor tomorrow?',
];
const TOOL_LABEL: Record<string, string> = { search_symbol: 'symbol search', get_quotes: 'quotes', technical_snapshot: 'technical analysis', company_news: 'news', get_portfolio: 'your holdings' };

export default function Advisor() {
  const t = useTheme();
  const { msgs, add, update, clear } = useChat();
  const linked = useSettings(s => s.backendLinked);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState(false);
  const listRef = useRef<FlatList<ChatMsg>>(null);
  const health = useQuery({ queryKey: ['backendHealth'], queryFn: backend.health, retry: 0, refetchInterval: 30_000 });
  const ready = linked && health.data?.gemini_configured;

  const send = async (q?: string) => {
    const question = (q ?? text).trim();
    if (!question || busy) return;
    setText('');
    add({ role: 'user', text: question });
    const id = add({ role: 'assistant', text: '' });
    setBusy(true);
    try {
      const history = useChat.getState().msgs.filter(m => m.id !== id && m.text && !m.error).slice(-12).map(m => ({ role: m.role, text: m.text }));
      const r = await askAdvisor(history, { sharePortfolio: share });
      const used = Array.from(new Set(r.tool_calls.filter(c => c.ok).map(c => TOOL_LABEL[c.name] ?? c.name)));
      update(id, { text: r.text + (used.length ? `\n\n— Data used: ${used.join(', ')} · ${r.model}` : `\n\n— ${r.model}`), sources: r.sources.filter(s => s.link || s.url).slice(0, 6).map(s => ({ title: `${s.publisher ?? ''}${s.title ? ` — ${s.title}` : ''}`, url: s.link ?? s.url })) });
    } catch (e: any) {
      update(id, { text: e instanceof BackendError ? e.message : String(e?.message ?? e), error: true });
    } finally { setBusy(false); setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100); }
  };

  const setup = !linked ? 'Link this phone to your MarketMind server in Settings (paste the device token).'
    : health.isError ? (health.error as Error).message
    : health.data && !health.data.gemini_configured ? 'The server is running but has no Gemini API key yet. Add GEMINI_API_KEY to backend/.env and restart it (docs/GEMINI_SETUP.md).' : null;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Header title="AI Research" subtitle="Gemini on your MarketMind server · tool-grounded" right={msgs.length ? <Btn small kind="ghost" title="Clear" onPress={clear} /> : null} />
      {setup ? (
        <View style={{ padding: 14 }}>
          <Card style={{ borderColor: t.warn }}>
            <T bold>AI research isn't available yet</T>
            <T mute size={13} style={{ marginVertical: 6 }}>{setup}</T>
            <Btn title="Open Settings" onPress={() => router.push('/settings')} />
          </Card>
        </View>
      ) : null}
      <FlatList ref={listRef} data={msgs} keyExtractor={m => m.id} contentContainerStyle={{ padding: 14, paddingBottom: 20 }}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
        ListEmptyComponent={ready ? <View>
          <T mute size={13} style={{ marginBottom: 10 }}>Answers come from Gemini. It must fetch every number through MarketMind's tools, and it cites its sources. Research only, not personal advice.</T>
          {SUGGESTIONS.map(s => <Pressable key={s} onPress={() => send(s)} style={{ borderColor: t.line, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 8, backgroundColor: t.card }}><Text style={{ color: t.text, fontSize: 14 }}>{s}</Text></Pressable>)}
        </View> : undefined}
        renderItem={({ item: m }) => (
          <View style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'stretch', maxWidth: m.role === 'user' ? '85%' : '100%', backgroundColor: m.role === 'user' ? t.accent : t.card, borderColor: m.error ? t.down : t.line, borderWidth: m.role === 'user' ? 0 : 1, borderRadius: 14, padding: 12, marginBottom: 10 }}>
            {m.text ? <Text selectable style={{ color: m.role === 'user' ? t.accentText : m.error ? t.down : t.text, fontSize: 14.5, lineHeight: 21 }}>{m.text}</Text>
              : <Text style={{ color: t.mute, fontStyle: 'italic' }}>Researching with tools…</Text>}
            {m.sources?.length ? <View style={{ marginTop: 8 }}>{m.sources.map((s: { title: string; url?: string }, i: number) => <Pressable key={i} onPress={() => s.url && WebBrowser.openBrowserAsync(s.url)}><Text style={{ color: t.accent, fontSize: 12, marginTop: 3 }} numberOfLines={2}>[{i + 1}] {s.title || s.url}</Text></Pressable>)}</View> : null}
          </View>
        )} />
      {ready ? (
        <View style={{ borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.card, padding: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
            <Switch value={share} onValueChange={setShare} trackColor={{ true: t.accent }} />
            <T mute size={12} style={{ flex: 1 }}>Share my holdings with this question</T>
          </View>
          <View style={{ flexDirection: 'row' }}>
            <TextInput value={text} onChangeText={setText} placeholder="Ask about a stock, sector or your portfolio…" placeholderTextColor={t.faint} multiline
              style={{ flex: 1, color: t.text, backgroundColor: t.card2, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, fontSize: 15, maxHeight: 110 }} />
            <Btn title="Send" disabled={!text.trim() || busy} loading={busy} onPress={() => send()} style={{ marginLeft: 8, alignSelf: 'flex-end' }} />
          </View>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}
