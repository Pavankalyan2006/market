/**
 * Event-driven alert engine.
 *  - Each condition has a stable key; we notify only when its state CHANGES (no repeats for an unchanged condition).
 *  - Per-key cooldown, expiry, priority, quiet hours (alerts still recorded in-app, push suppressed).
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { analyzeStock } from '../agents/chief';
import { getQuotes } from '../agents/market';
import { displaySymbol } from '../data/universe';
import { inr, pct } from '../lib/format';
import { istParts, marketSession } from '../lib/time';
import { allWatched, computeHoldings, useAlerts, usePortfolio, useWatch, type AlertEvent, type AlertKind } from '../store';

const DISCLAIMER = 'AI-generated research signal, not a guaranteed outcome or personalised recommendation.';

export async function setupNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('signals', { name: 'Signals & price alerts', importance: Notifications.AndroidImportance.HIGH });
    await Notifications.setNotificationChannelAsync('info', { name: 'News & market updates', importance: Notifications.AndroidImportance.DEFAULT });
  }
  const cur = await Notifications.getPermissionsAsync();
  if (!cur.granted) await Notifications.requestPermissionsAsync();
}

function inQuietHours(start: number, end: number) {
  const h = istParts().h;
  return start > end ? h >= start || h < end : h >= start && h < end;
}

interface Candidate { key: string; state: string; kind: AlertKind; symbol: string; title: string; body: string; priority: AlertEvent['priority']; ttlHours: number }

async function emit(c: Candidate, now = Date.now()) {
  const st = useAlerts.getState();
  const prev = st.lastState[c.key];
  if (prev && prev.value === c.state) return false;                                        // unchanged condition
  if (prev && now - prev.at < st.prefs.cooldownHours * 3600_000 && c.priority !== 'high') { st.setLastState(c.key, c.state); return false; } // cooldown
  st.setLastState(c.key, c.state);
  st.push({ key: c.key, kind: c.kind, symbol: c.symbol, title: c.title, body: c.body, priority: c.priority, at: now, expiresAt: now + c.ttlHours * 3600_000 });
  if (!inQuietHours(st.prefs.quietStart, st.prefs.quietEnd) || c.priority === 'high' && c.kind === 'stop') {
    await Notifications.scheduleNotificationAsync({
      content: { title: c.title, body: c.body, data: { symbol: c.symbol }, ...(Platform.OS === 'android' ? { channelId: c.priority === 'low' ? 'info' : 'signals' } : {}) } as any,
      trigger: null,
    }).catch(() => undefined);
  }
  return true;
}

export interface EvalSummary { checked: number; fired: number; errors: string[]; at: number }

export async function evaluateAlerts(opts: { maxSymbols?: number } = {}): Promise<EvalSummary> {
  const { prefs, rules } = useAlerts.getState();
  const out: EvalSummary = { checked: 0, fired: 0, errors: [], at: Date.now() };
  if (!prefs.enabled) return out;
  const holdings = computeHoldings(usePortfolio.getState().txns).filter(h => h.qty > 0);
  const symbols = Array.from(new Set([...allWatched(useWatch.getState().lists), ...holdings.map(h => h.symbol), ...rules.filter(r => r.active).map(r => r.symbol)])).slice(0, opts.maxSymbols ?? 25);
  const today = new Date().toISOString().slice(0, 10);
  const fire = async (c: Candidate) => { if (await emit(c)) out.fired++; };

  // price rules first (cheap, one batch call)
  let quotes = [] as Awaited<ReturnType<typeof getQuotes>>;
  try { quotes = await getQuotes([...symbols, '^NSEI']); } catch (e: any) { out.errors.push(`Quotes: ${e.message}`); }
  const qOf = (s: string) => quotes.find(q => q.symbol === s);
  for (const r of rules.filter(x => x.active)) {
    const q = qOf(r.symbol); if (!q) continue;
    const hit = r.kind === 'price_above' || r.kind === 'target' ? q.price >= r.level : q.price <= r.level;
    const label = { price_above: 'crossed above', price_below: 'fell below', stop: 'hit stop-loss', target: 'reached target' }[r.kind];
    if (hit) await fire({ key: `rule:${r.id}`, state: 'hit', kind: r.kind === 'stop' ? 'stop' : r.kind === 'target' ? 'target' : 'price', symbol: r.symbol,
      title: `${displaySymbol(r.symbol)} ${label} ${inr(r.level)}`, body: `Last price ${inr(q.price)} (${pct(q.changePct)}), data ~${q.delayMinutes} min delayed.`, priority: r.kind === 'stop' ? 'high' : 'normal', ttlHours: 24 });
    else if (useAlerts.getState().lastState[`rule:${r.id}`]?.value === 'hit') useAlerts.getState().setLastState(`rule:${r.id}`, 'clear'); // re-arm once price moves back
  }

  // market-wide
  const nifty = qOf('^NSEI');
  if (nifty && prefs.market) {
    const state = nifty.changePct <= -2 ? 'correction' : nifty.changePct >= 2 ? 'surge' : 'normal';
    if (state !== 'normal') await fire({ key: `mkt:${today}`, state, kind: 'market', symbol: '^NSEI', title: state === 'correction' ? `Market correction: NIFTY ${pct(nifty.changePct)}` : `Strong market rally: NIFTY ${pct(nifty.changePct)}`, body: `NIFTY 50 at ${nifty.price.toFixed(1)}. Review open positions and stop levels.`, priority: 'high', ttlHours: 12 });
  }

  // per-symbol intelligence
  for (const s of symbols) {
    out.checked++;
    try {
      const intel = await analyzeStock(s, { withML: false });
      const t = intel.technical.data, sig = intel.signal.data, q = intel.quote ?? qOf(s);
      const name = displaySymbol(s);
      if (prefs.signals && sig) {
        const prevSig = useAlerts.getState().lastSignals[s];
        useAlerts.getState().setLastSignal(s, sig.type);
        const actionable = (sig.type === 'Potential Buy' || sig.type === 'Exit' || sig.type === 'Reduce') && sig.confidence >= prefs.minConfidence;
        if (actionable && prevSig !== sig.type) {
          const buy = sig.type === 'Potential Buy';
          await fire({ key: `sig:${s}`, state: sig.type, kind: buy ? 'buy' : 'sell', symbol: s, priority: 'high', ttlHours: 72,
            title: `${name}: ${buy ? 'Potential buying opportunity' : sig.type === 'Exit' ? 'Potential exit signal' : 'Potential reduce signal'}`,
            body: [`Price ${inr(sig.price)} · Confidence ${sig.confidence}%`, sig.entryLow ? `Zone ${inr(sig.entryLow)}–${inr(sig.entryHigh)}` : '', sig.targetLow ? `Target ${inr(sig.targetLow)}–${inr(sig.targetHigh)}` : '', sig.stop ? `Invalidation ${inr(sig.stop)}` : '',
              `Why: ${sig.supporting.slice(0, 3).map(e => e.label).join(', ')}`, DISCLAIMER].filter(Boolean).join('\n') });
        }
      }
      if (prefs.technical && t) {
        if (t.breakout) await fire({ key: `bo:${s}:${today}`, state: 'breakout', kind: 'breakout', symbol: s, title: `${name}: breakout detected`, body: `${t.breakout}. ${DISCLAIMER}`, priority: 'normal', ttlHours: 24 });
        if (t.breakdown) await fire({ key: `bd:${s}:${today}`, state: 'breakdown', kind: 'breakdown', symbol: s, title: `${name}: breakdown detected`, body: `${t.breakdown}. ${DISCLAIMER}`, priority: 'high', ttlHours: 24 });
        if ((t.volRatio ?? 0) >= prefs.volumeMultiple) await fire({ key: `vol:${s}:${today}`, state: 'surge', kind: 'volume', symbol: s, title: `${name}: unusual volume`, body: `Volume ${t.volRatio?.toFixed(1)}× the 20-day average.`, priority: 'normal', ttlHours: 12 });
      }
      if (q && Math.abs(q.changePct) >= prefs.moveThresholdPct) await fire({ key: `mv:${s}:${today}`, state: q.changePct > 0 ? 'up' : 'down', kind: 'volatility', symbol: s, title: `${name} ${q.changePct > 0 ? 'up' : 'down'} ${pct(q.changePct)} today`, body: `Price ${inr(q.price)}, data ~${q.delayMinutes} min delayed.`, priority: 'normal', ttlHours: 12 });
      if (prefs.news && intel.news.data) {
        for (const n of intel.news.data.items.filter(x => Date.now() - x.time < 36 * 3600_000 && (Math.abs(x.tone) >= 2 || x.catalyst === 'Earnings' || x.catalyst === 'Regulatory')).slice(0, 2)) {
          await fire({ key: `news:${s}:${n.id}`, state: 'seen', kind: n.catalyst === 'Earnings' ? 'earnings' : 'news', symbol: s, title: `${name}: ${n.catalyst ?? 'significant'} news${n.unverified ? ' (unverified)' : ''}`, body: `${n.title} — ${n.publisher}`, priority: 'low', ttlHours: 48 });
        }
      }
      const h = holdings.find(x => x.symbol === s);
      if (prefs.portfolio && h && q && h.avgCost) {
        const dd = q.price / h.avgCost - 1;
        const state = dd <= -0.2 ? 'loss20' : dd <= -0.1 ? 'loss10' : 'ok';
        if (state !== 'ok') await fire({ key: `pf:${s}`, state, kind: 'portfolio', symbol: s, title: `Portfolio risk: ${name} ${pct(dd * 100)} from your cost`, body: `Avg cost ${inr(h.avgCost)}, price ${inr(q.price)}. Review your plan for this position.`, priority: 'high', ttlHours: 48 });
        else useAlerts.getState().setLastState(`pf:${s}`, 'ok');
      }
    } catch (e: any) { out.errors.push(`${s}: ${e?.message ?? e}`); }
  }
  return out;
}

/** Only worth running in the background around market hours. */
export const shouldRunInBackground = () => { const s = marketSession(); return s === 'open' || s === 'pre-open' || (s === 'closed' && istParts().h < 17); };
