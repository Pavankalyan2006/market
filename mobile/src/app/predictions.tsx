import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { getDaily } from '../agents/market';
import { displaySymbol } from '../data/universe';
import { Btn, Card, Empty, Grid, H, KV, Row, Screen, T } from '../ui/components';
import { useTheme } from '../ui/theme';
import { inr } from '../lib/format';
import { fmtDate } from '../lib/time';
import { usePredictions, type PredictionRecord } from '../store';

const TRADING_DAY_MS = 86400_000 * 1.45; // ~calendar days per trading day

export default function Predictions() {
  const t = useTheme();
  const { records, resolve, clear } = usePredictions();
  const [busy, setBusy] = useState(false);
  const due = (r: PredictionRecord) => !r.resolvedPrice && Date.now() - r.createdAt >= r.days * TRADING_DAY_MS;
  const resolveDue = async () => {
    setBusy(true);
    try {
      const bySym = new Map<string, PredictionRecord[]>();
      records.filter(due).forEach(r => bySym.set(r.symbol, [...(bySym.get(r.symbol) ?? []), r]));
      for (const [sym, rs] of bySym) {
        const d = await getDaily(sym).catch(() => null); if (!d) continue;
        for (const r of rs) {
          // count trading sessions after the prediction; resolve at the close of the horizon-th session
          const after = d.candles.filter(c => c.t > r.createdAt);
          if (after.length >= r.days) resolve(r.id, after[r.days - 1].c);
        }
      }
    } finally { setBusy(false); }
  };
  const resolved = records.filter(r => r.resolvedPrice != null);
  const stats = useMemo(() => {
    const dirCalls = resolved.filter(r => r.direction !== 'Sideways');
    const dirHits = dirCalls.filter(r => (r.direction === 'Up') === ((r.resolvedPrice as number) > r.priceAtPrediction)).length;
    const inRange = resolved.filter(r => (r.resolvedPrice as number) >= r.bear && (r.resolvedPrice as number) <= r.bull).length;
    const brier = resolved.length ? resolved.reduce((s, r) => s + (r.pUp - ((r.resolvedPrice as number) > r.priceAtPrediction ? 1 : 0)) ** 2, 0) / resolved.length : undefined;
    return { dirCalls: dirCalls.length, dirAcc: dirCalls.length ? dirHits / dirCalls.length : undefined, inRange: resolved.length ? inRange / resolved.length : undefined, brier };
  }, [resolved]);
  return (
    <Screen>
      <Card>
        <H>Track record (your device)</H>
        <T mute size={12.5}>Every prediction shown on a stock page is logged here (once per stock, horizon and day). When its horizon has passed, it's checked against the actual closing price. These are real outcomes, not a backtest.</T>
        <Grid>
          <KV label="Predictions logged" value={String(records.length)} />
          <KV label="Resolved" value={String(resolved.length)} />
          <KV label="Direction accuracy" value={stats.dirAcc != null ? `${(stats.dirAcc * 100).toFixed(0)}% of ${stats.dirCalls}` : '—'} />
          <KV label="Inside 10–90% range" value={stats.inRange != null ? `${(stats.inRange * 100).toFixed(0)}% (ideal ≈ 80%)` : '—'} />
          <KV label="Brier score" value={stats.brier != null ? `${stats.brier.toFixed(3)} (0.25 = coin flip)` : '—'} />
        </Grid>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <Btn title={`Check outcomes (${records.filter(due).length} due)`} loading={busy} onPress={resolveDue} />
          {records.length ? <Btn title="Clear log" kind="ghost" onPress={clear} /> : null}
        </View>
      </Card>
      {!records.length ? <Empty title="No predictions yet" body="Open any stock's AI Intelligence tab to generate and log predictions." /> : (
        <Card>
          <H>Log</H>
          {records.slice(0, 200).map(r => {
            const res = r.resolvedPrice;
            const hit = res != null && r.direction !== 'Sideways' ? (r.direction === 'Up') === (res > r.priceAtPrediction) : undefined;
            return (
              <Row key={r.id} onPress={() => router.push({ pathname: '/stock/[symbol]', params: { symbol: r.symbol } })}>
                <View style={{ flex: 1 }}>
                  <T bold size={13}>{displaySymbol(r.symbol)} · {r.horizonLabel}</T>
                  <T faint size={11.5}>{fmtDate(r.createdAt)} at {inr(r.priceAtPrediction, 0)} → {r.direction} ({(r.pUp * 100).toFixed(0)}%), range {inr(r.bear, 0)}–{inr(r.bull, 0)}</T>
                </View>
                <T size={12.5} bold color={res == null ? t.faint : hit === undefined ? t.mute : hit ? t.up : t.down}>{res == null ? (due(r) ? 'due' : 'pending') : `${inr(res, 0)} ${hit === undefined ? '' : hit ? '✓' : '✕'}`}</T>
              </Row>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}
