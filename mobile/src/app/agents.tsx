import React from 'react';
import { View } from 'react-native';
import { AGENTS, type AgentId } from '../agents/core';
import { displaySymbol } from '../data/universe';
import { Btn, Card, Empty, H, Row, Screen, T } from '../ui/components';
import { useTheme } from '../ui/theme';
import { fmtDateTime } from '../lib/time';
import { useActivity } from '../store';

export default function Agents() {
  const t = useTheme();
  const { items, clear } = useActivity();
  const stats = (Object.keys(AGENTS) as AgentId[]).map(id => {
    const runs = items.filter(i => i.agent === id);
    return { id, runs: runs.length, fails: runs.filter(r => !r.ok).length, avg: runs.length ? Math.round(runs.reduce((s, r) => s + r.ms, 0) / runs.length) : 0 };
  });
  return (
    <Screen>
      <Card>
        <H>Agents (last {items.length} runs)</H>
        {stats.map(s => (
          <Row key={s.id}>
            <View style={{ flex: 1 }}><T bold size={13}>{AGENTS[s.id].name}</T><T faint size={11.5}>{AGENTS[s.id].role}</T></View>
            <T size={12} mute>{s.runs ? `${s.runs} runs · ${s.avg} ms${s.fails ? ` · ${s.fails} failed` : ''}` : 'idle'}</T>
          </Row>
        ))}
        <T faint size={11} style={{ marginTop: 6 }}>Each agent runs on its own. If one fails, the others still produce results and the failure is shown here.</T>
      </Card>
      {!items.length ? <Empty title="No agent activity yet" body="Open a stock or run the scanner." /> : (
        <Card>
          <H right={<Btn small kind="ghost" title="Clear" onPress={clear} />}>Activity log</H>
          {items.map(a => (
            <Row key={a.id}>
              <T size={13} color={a.ok ? t.up : t.down} style={{ width: 18 }}>{a.ok ? '✓' : '✕'}</T>
              <View style={{ flex: 1 }}><T size={13}>{AGENTS[a.agent]?.name} · {displaySymbol(a.subject)}</T>{a.error ? <T size={11.5} color={t.down}>{a.error}</T> : null}</View>
              <T faint size={11}>{a.ms} ms · {fmtDateTime(a.at)}</T>
            </Row>
          ))}
        </Card>
      )}
    </Screen>
  );
}
