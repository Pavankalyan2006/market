/**
 * Client for the MarketMind backend. All AI (Gemini) runs server-side; this app never holds an AI provider key.
 * The only secret on the phone is the per-installation device token for the user's own backend (stored in SecureStore).
 * Local development: backend on the PC at 127.0.0.1:8000, reached from the phone via `adb reverse tcp:8000 tcp:8000`.
 */
import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = 'marketmind_device_token';
const URL_KEY = 'marketmind_backend_url';
export const DEFAULT_URL = 'http://localhost:8000';

export const saveDeviceToken = (t: string) => SecureStore.setItemAsync(TOKEN_KEY, t.trim());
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
  researchNote: (symbol: string) => call<{ note: ResearchNote; model: string; request_id: string; generated_at: string }>('/v1/ai/research-note', { method: 'POST', body: JSON.stringify({ symbol }) }, 180_000),
};
