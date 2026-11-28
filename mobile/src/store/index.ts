import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { AgentId } from '../agents/core';
import type { SignalType } from '../agents/signal';

const storage = createJSONStorage(() => AsyncStorage);
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

// ---------------- Settings ----------------
export type ThemeMode = 'dark' | 'light' | 'system';
export interface SettingsState {
  theme: ThemeMode; capital: number; riskPerTrade: number; aiEffort: 'low' | 'medium' | 'high';
  consentAccepted: boolean; backendLinked: boolean;
  set: (p: Partial<Omit<SettingsState, 'set'>>) => void;
}
export const useSettings = create<SettingsState>()(persist(set => ({
  theme: 'dark', capital: 500000, riskPerTrade: 0.01, aiEffort: 'medium', consentAccepted: false, backendLinked: false,
  set: p => set(p),
}), { name: 'mm-settings', storage }));

// ---------------- Watchlists ----------------
export interface Watchlist { id: string; name: string; symbols: string[] }
interface WatchState {
  lists: Watchlist[]; activeId: string;
  add: (sym: string, listId?: string) => void; remove: (sym: string, listId?: string) => void;
  createList: (name: string) => void; deleteList: (id: string) => void; setActive: (id: string) => void;
  isWatched: (sym: string) => boolean;
}
export const useWatch = create<WatchState>()(persist((set, get) => ({
  lists: [{ id: 'default', name: 'My Watchlist', symbols: ['RELIANCE.NS', 'TCS.NS', 'HDFCBANK.NS', 'INFY.NS', 'ICICIBANK.NS'] }], activeId: 'default',
  add: (sym, listId) => set(s => ({ lists: s.lists.map(l => l.id === (listId ?? s.activeId) && !l.symbols.includes(sym) ? { ...l, symbols: [...l.symbols, sym] } : l) })),
  remove: (sym, listId) => set(s => ({ lists: s.lists.map(l => l.id === (listId ?? s.activeId) ? { ...l, symbols: l.symbols.filter(x => x !== sym) } : l) })),
  createList: name => set(s => { const id = uid(); return { lists: [...s.lists, { id, name, symbols: [] }], activeId: id }; }),
  deleteList: id => set(s => { const lists = s.lists.filter(l => l.id !== id); return { lists: lists.length ? lists : s.lists, activeId: lists[0]?.id ?? s.activeId }; }),
  setActive: id => set({ activeId: id }),
  isWatched: sym => get().lists.some(l => l.symbols.includes(sym)),
}), { name: 'mm-watch', storage }));
export const allWatched = (lists: Watchlist[]) => Array.from(new Set(lists.flatMap(l => l.symbols)));

// ---------------- Portfolio ----------------
export interface Txn { id: string; symbol: string; side: 'BUY' | 'SELL'; qty: number; price: number; date: number; fees: number; note?: string }
export interface Dividend { id: string; symbol: string; amount: number; date: number }
interface PortfolioState {
  txns: Txn[]; dividends: Dividend[];
  addTxn: (t: Omit<Txn, 'id'>) => void; removeTxn: (id: string) => void;
  addDividend: (d: Omit<Dividend, 'id'>) => void; removeDividend: (id: string) => void;
}
export const usePortfolio = create<PortfolioState>()(persist(set => ({
  txns: [], dividends: [],
  addTxn: t => set(s => ({ txns: [...s.txns, { ...t, id: uid() }].sort((a, b) => a.date - b.date) })),
  removeTxn: id => set(s => ({ txns: s.txns.filter(t => t.id !== id) })),
  addDividend: d => set(s => ({ dividends: [...s.dividends, { ...d, id: uid() }] })),
  removeDividend: id => set(s => ({ dividends: s.dividends.filter(d => d.id !== id) })),
}), { name: 'mm-portfolio', storage }));

export interface Holding { symbol: string; qty: number; avgCost: number; invested: number; realized: number; fees: number }
/** Average-cost method; realized P&L booked on sells. */
export function computeHoldings(txns: Txn[]): Holding[] {
  const m = new Map<string, Holding>();
  for (const t of [...txns].sort((a, b) => a.date - b.date)) {
    const h = m.get(t.symbol) ?? { symbol: t.symbol, qty: 0, avgCost: 0, invested: 0, realized: 0, fees: 0 };
    h.fees += t.fees;
    if (t.side === 'BUY') { const cost = h.avgCost * h.qty + t.price * t.qty + t.fees; h.qty += t.qty; h.avgCost = h.qty ? cost / h.qty : 0; }
    else { const q = Math.min(t.qty, h.qty); h.realized += (t.price - h.avgCost) * q - t.fees; h.qty -= q; if (h.qty === 0) h.avgCost = 0; }
    h.invested = h.avgCost * h.qty;
    m.set(t.symbol, h);
  }
  return [...m.values()];
}

// ---------------- Alerts ----------------
export type AlertKind = 'buy' | 'sell' | 'stop' | 'target' | 'breakout' | 'breakdown' | 'volume' | 'volatility' | 'news' | 'earnings' | 'market' | 'portfolio' | 'price';
export interface AlertRule { id: string; symbol: string; kind: 'price_above' | 'price_below' | 'stop' | 'target'; level: number; active: boolean; createdAt: number }
export interface AlertEvent { id: string; key: string; kind: AlertKind; symbol: string; title: string; body: string; priority: 'high' | 'normal' | 'low'; at: number; read: boolean; expiresAt: number }
export interface AlertPrefs {
  enabled: boolean; signals: boolean; technical: boolean; news: boolean; market: boolean; portfolio: boolean;
  volumeMultiple: number; moveThresholdPct: number; cooldownHours: number; quietStart: number; quietEnd: number; minConfidence: number;
}
interface AlertState {
  prefs: AlertPrefs; rules: AlertRule[]; history: AlertEvent[];
  /** last state per condition key, to fire only on change */
  lastState: Record<string, { value: string; at: number }>;
  lastSignals: Record<string, SignalType>;
  setPrefs: (p: Partial<AlertPrefs>) => void;
  addRule: (r: Omit<AlertRule, 'id' | 'createdAt' | 'active'>) => void; removeRule: (id: string) => void; toggleRule: (id: string) => void;
  push: (e: Omit<AlertEvent, 'id' | 'read'>) => void; markAllRead: () => void; clearHistory: () => void;
  setLastState: (key: string, value: string) => void; setLastSignal: (sym: string, s: SignalType) => void;
}
export const useAlerts = create<AlertState>()(persist(set => ({
  prefs: { enabled: true, signals: true, technical: true, news: true, market: true, portfolio: true, volumeMultiple: 2, moveThresholdPct: 4, cooldownHours: 6, quietStart: 22, quietEnd: 7, minConfidence: 55 },
  rules: [], history: [], lastState: {}, lastSignals: {},
  setPrefs: p => set(s => ({ prefs: { ...s.prefs, ...p } })),
  addRule: r => set(s => ({ rules: [...s.rules, { ...r, id: uid(), active: true, createdAt: Date.now() }] })),
  removeRule: id => set(s => ({ rules: s.rules.filter(r => r.id !== id) })),
  toggleRule: id => set(s => ({ rules: s.rules.map(r => (r.id === id ? { ...r, active: !r.active } : r)) })),
  push: e => set(s => ({ history: [{ ...e, id: uid(), read: false }, ...s.history].slice(0, 300) })),
  markAllRead: () => set(s => ({ history: s.history.map(h => ({ ...h, read: true })) })),
  clearHistory: () => set({ history: [] }),
  setLastState: (key, value) => set(s => ({ lastState: { ...s.lastState, [key]: { value, at: Date.now() } } })),
  setLastSignal: (sym, sig) => set(s => ({ lastSignals: { ...s.lastSignals, [sym]: sig } })),
}), { name: 'mm-alerts', storage }));

// ---------------- Prediction log (compare past predictions with outcomes) ----------------
export interface PredictionRecord { id: string; symbol: string; horizonKey: string; horizonLabel: string; days: number; createdAt: number; priceAtPrediction: number; bear: number; base: number; bull: number; pUp: number; direction: string; method: string; resolvedPrice?: number; resolvedAt?: number }
interface PredState { records: PredictionRecord[]; log: (r: Omit<PredictionRecord, 'id'>[]) => void; resolve: (id: string, price: number) => void; clear: () => void }
export const usePredictions = create<PredState>()(persist(set => ({
  records: [],
  log: rs => set(s => {
    // one record per symbol+horizon per day
    const day = (t: number) => new Date(t).toDateString();
    const fresh = rs.filter(r => !s.records.some(x => x.symbol === r.symbol && x.horizonKey === r.horizonKey && day(x.createdAt) === day(r.createdAt)));
    return { records: [...fresh.map(r => ({ ...r, id: uid() })), ...s.records].slice(0, 1000) };
  }),
  resolve: (id, price) => set(s => ({ records: s.records.map(r => (r.id === id ? { ...r, resolvedPrice: price, resolvedAt: Date.now() } : r)) })),
  clear: () => set({ records: [] }),
}), { name: 'mm-predictions', storage }));

// ---------------- Agent activity (in-memory + short persisted tail) ----------------
export interface AgentActivity { id: string; agent: AgentId; subject: string; ok: boolean; ms: number; at: number; error?: string }
interface ActivityState { items: AgentActivity[]; add: (a: Omit<AgentActivity, 'id'>) => void; clear: () => void }
export const useActivity = create<ActivityState>()(persist(set => ({
  items: [],
  add: a => set(s => ({ items: [{ ...a, id: uid() }, ...s.items].slice(0, 200) })),
  clear: () => set({ items: [] }),
}), { name: 'mm-activity', storage }));

// ---------------- Advisor chat ----------------
export interface ChatMsg { id: string; role: 'user' | 'assistant'; text: string; at: number; sources?: { title: string; url?: string }[]; error?: boolean }
interface ChatState { msgs: ChatMsg[]; add: (m: Omit<ChatMsg, 'id' | 'at'>) => string; update: (id: string, p: Partial<ChatMsg>) => void; clear: () => void }
export const useChat = create<ChatState>()(persist(set => ({
  msgs: [],
  add: m => { const id = uid(); set(s => ({ msgs: [...s.msgs, { ...m, id, at: Date.now() }].slice(-100) })); return id; },
  update: (id, p) => set(s => ({ msgs: s.msgs.map(m => (m.id === id ? { ...m, ...p } : m)) })),
  clear: () => set({ msgs: [] }),
}), { name: 'mm-chat', storage }));
