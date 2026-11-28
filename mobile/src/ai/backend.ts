/**
 * Client for the MarketMind backend. All AI (Gemini) runs server-side; this app never holds an AI provider key.
 * The only secret on the phone is the per-installation device token for the user's own backend (stored in SecureStore).
 * Local development: backend on the PC at 127.0.0.1:8000, reached from the phone via `adb reverse tcp:8000 tcp:8000`.
 */
import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = 'marketmind_device_token';
const URL_KEY = 'marketmind_backend_url';
export const DEFAULT_URL = 'http://localhost:8000';

// Pasted tokens often carry surrounding whitespace or quotes (e.g. copied from a .env line); the token itself never contains them.
export const cleanToken = (t: string) => t.trim().replace(/^["'`]+|["'`]+$/g, '').trim();
export const saveDeviceToken = (t: string) => SecureStore.setItemAsync(TOKEN_KEY, cleanToken(t));
export const deleteDeviceToken = () => SecureStore.deleteItemAsync(TOKEN_KEY);
export const hasDeviceToken = async () => !!(await SecureStore.getItemAsync(TOKEN_KEY));
export const getBackendUrl = async () => (await SecureStore.getItemAsync(URL_KEY)) || DEFAULT_URL;
export const saveBackendUrl = (u: string) => SecureStore.setItemAsync(URL_KEY, u.trim().replace(/\/+$/, ''));

export class BackendError extends Error {
  constructor(public code: string, message: string, public status?: number) { super(message); }
}

async function call<T>(path: string, init: RequestInit = {}, timeoutMs = 120_000): Promise<T> {
  const base = await getBackendUrl();
  const token = await SecureStore.getItemAsync(TOKEN_KEY);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let r: Response;
  try {
    r = await fetch(base + path, { ...init, signal: ctrl.signal, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers ?? {}) } });
  } catch (e: any) {
    throw new BackendError('unreachable', e?.name === 'AbortError' ? 'The MarketMind server took too long to respond.' : `Can't reach the MarketMind server at ${base}. On the PC, start the backend and run "adb reverse tcp:8000 tcp:8000".`);
  } finally { clearTimeout(timer); }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const d = (body as any)?.detail;
    const code = typeof d === 'object' && d?.code ? d.code : r.status === 401 ? 'unauthorized' : `http_${r.status}`;
    const msg = typeof d === 'object' && d?.message ? d.message : typeof d === 'string' ? d : `Server error ${r.status}`;
    throw new BackendError(code, code === 'unauthorized' ? 'The device token is missing or wrong. Paste the token from backend/.env in Settings.' : msg, r.status);
  }
  return body as T;
}

export type TokenStatus = 'ok' | 'missing' | 'invalid' | 'unreachable' | 'server_unconfigured';

/** Checks the saved device token against the server with an authenticated request, instead of only checking that one is stored. */
export async function verifyDeviceToken(): Promise<TokenStatus> {
  if (!(await hasDeviceToken())) return 'missing';
  try {
    await call('/v1/ai/usage', {}, 8_000);
    return 'ok';
  } catch (e) {
    if (e instanceof BackendError) {
      if (e.code === 'unauthorized') return 'invalid';
      if (e.status === 503) return 'server_unconfigured';
    }
    return 'unreachable';
  }
}

export interface Health { status: string; version: string; ai_provider: string; gemini_configured: boolean; device_auth_configured: boolean }
export interface ChatReply { text: string; model: string; request_id: string; tool_calls: { name: string; ok: boolean; error?: string }[]; sources: { title?: string; publisher?: string; link?: string; url?: string; date?: string }[]; generated_at: string }
export interface ResearchNote {
  symbol: string; as_of: string; outlook: string; summary: string; bullish_factors: string[]; bearish_factors: string[]; key_risks: string[];
  catalysts_to_watch: string[]; invalidation_conditions: string[]; open_questions: string[]; confidence: string; citations: string[];
}
export interface Usage { requests: number; errors: number; input_tokens: number; output_tokens: number; est_cost_usd: number; daily_budget_usd: number; note: string }

export const backend = {
  health: () => call<Health>('/v1/health', {}, 8_000),
  aiHealth: () => call<{ status: string; detail?: string; unavailable_models?: string[] }>('/v1/ai/health', {}, 20_000),
  usage: () => call<Usage>('/v1/ai/usage', {}, 8_000),
  chat: (messages: { role: 'user' | 'assistant'; text: string }[], portfolio?: { symbol: string; qty: number; avg_cost: number }[]) =>
    call<ChatReply>('/v1/ai/chat', { method: 'POST', body: JSON.stringify({ messages, portfolio: portfolio ?? null, share_portfolio: !!portfolio?.length }) }),
  marketRegime: () => call<any>('/v1/market/regime', {}, 60_000),
  sectors: () => call<any>('/v1/market/sectors', {}, 60_000),
  macro: () => call<any>('/v1/macro/overview', {}, 60_000),
  freshness: () => call<any>('/v1/market-data/freshness', {}, 60_000),
  refreshMarketData: () => call<any>('/v1/market-data/refresh', { method: 'POST' }, 300_000),
  scan: (kind: string, q: Record<string, string | number | undefined> = {}) =>
    call<any>(`/v1/scanner/${kind}?${Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')}`, {}, 60_000),
  modelsHealth: (source?: string) => call<any>(`/v1/models/health${source ? `?source=${source}` : ''}`, {}, 60_000),
  backtest: (body: Record<string, unknown>) => call<any>('/v1/backtests', { method: 'POST', body: JSON.stringify(body) }, 180_000),
  robustness: (body: Record<string, unknown>) => call<any>('/v1/backtests/robustness', { method: 'POST', body: JSON.stringify(body) }, 300_000),
  predictPerspectives: (symbol: string) => call<PerspectivePrediction>(`/v1/research/predict/${encodeURIComponent(symbol)}`, {}, 90_000),
  runResearch: (symbol: string) => call<ResearchRun>('/v1/research/run', { method: 'POST', body: JSON.stringify({ symbol }) }, 600_000),
  researchRuns: (symbol?: string) => call<{ run_id: string; symbol: string; generated_at: string; label: string; duration_seconds: number }[]>(`/v1/research/runs${symbol ? `?symbol=${encodeURIComponent(symbol)}` : ''}`, {}, 15_000),
  getRun: (id: string) => call<ResearchRun>(`/v1/research/runs/${encodeURIComponent(id)}`, {}, 15_000),
  researchNote: (symbol: string) => call<{ note: ResearchNote; model: string; request_id: string; generated_at: string }>('/v1/ai/research-note', { method: 'POST', body: JSON.stringify({ symbol }) }, 180_000),
};

export interface Point { claim: string; evidence_ids: string[] }
export interface Finding { stance: string; confidence: string; summary: string; key_points: Point[]; risks: Point[]; uncertainties: string[] }
export interface HorizonForecast {
  horizon_sessions: number; status: 'validated' | 'baseline_only' | 'unsupported'; reason?: string; selected_model?: string;
  price_q10?: number; price_median?: number; price_q90?: number; return_q10_pct?: number; return_median_pct?: number; return_q90_pct?: number;
  directional_probability_up?: number | null; validation_points?: number; training_period?: string[]; limitations?: string[];
  distribution_metrics?: Record<string, { n_tests: number; coverage_80: number; pinball: number; mae_median_return: number }>;
  direction_metrics?: { accuracy: number; baseline_accuracy: number; precision: number; recall: number; f1: number; brier: number; brier_baseline: number; validated: boolean } | null;
}
export interface ResearchRun {
  run_id: string; symbol: string; name: string; generated_at: string; duration_seconds: number; latest_price: number; price_time: string;
  signal: { label: string; score: number; components: { component: string; score: number; weight: number }[]; invalidation_level: number; target_scenarios: Record<string, number>; risk_reward: number | null; entry_research_range: number[] | null; review_by: string; research_horizon: string; note: string; computed_by: string };
  final_report: { headline: string; business_overview: string; bull_case: Point[]; base_case: string; bear_case: Point[]; key_risks: Point[]; agent_disagreements: string[]; what_would_change_the_view: string[]; open_questions: string[]; research_confidence: string } | null;
  agent_findings: Record<string, Finding>;
  adversarial_review: { objections: { target_agent: string; objection: string; severity: string; evidence_ids: string[] }[]; missing_evidence: string[]; overall: string } | null;
  audit: { passed: boolean; citations_checked: number; invalid_citations: number; uncited_claims: number; critical_objections: number; stale_data: boolean; missing_categories: string[]; issues: { agent: string; type: string; detail: string }[] };
  agents: { key: string; name: string; status: string; seconds: number; error: string | null; model_role: string }[];
  forecast: { engine_version: string; data_as_of: string; horizons: HorizonForecast[] } | null;
  evidence: Record<string, { id: string; category: string; label: string; value: unknown; source: string; as_of?: string | null; url?: string | null; data_class: string; note?: string | null }>;
  data_errors: string[]; versions: Record<string, string | null>; disclaimer: string;
}

export interface PerspectiveView {
  label: string; status: string; median: number; low: number; high: number; expected_return_pct: number; direction: 'up' | 'down' | 'flat';
  validation: { tests: number; mae_pct: number; random_walk_mae_pct: number; skill_vs_random_walk_pct: number; direction_hit_rate: number | null; dm_p_value: number | null; independent_periods: number };
  beats_baseline: boolean; parameters: { fitted: number | null };
}
export interface PerspectivePrediction {
  symbol: string; name: string; engine_version: string; current_price: number; data_as_of: string; price_time: string; source: string; generated_at: string; method: string;
  horizons: { horizon_sessions: number; perspectives: Record<string, PerspectiveView>;
    consensus: { median: number; low: number; high: number; expected_return_pct: number; basis: string; skilled_perspectives: string[] };
    agreement: { up: string[]; down: string[]; flat: string[]; disagreement: boolean } }[];
  market_beta: { label: string; status: string; reason?: string; beta_1y?: number; idiosyncratic_vol_daily_pct?: number; note?: string;
    scenarios_20_sessions?: { nifty_move_pct: number; stock_expected_pct: number; stock_range_pct: [number, number] }[] };
  technical: { label: string; status: string; reason?: string; atr14?: number; atr_channel_20_sessions?: [number, number]; supports?: { level: number; touches: number }[]; resistances?: { level: number; touches: number }[]; trend?: Record<string, string>; note?: string };
  fundamental: { label: string; status: string; reason?: string; analyst_target_mean?: number; analyst_count?: number; implied_return_pct?: number; note?: string };
  news_sentiment: { label: string; status: string; reason?: string };
}
