/** Shared agent contract: every agent returns a typed result or a contained failure — one agent failing never breaks the others. */
export type AgentId = 'chief' | 'research' | 'technical' | 'fundamental' | 'news' | 'sentiment' | 'ml' | 'signal' | 'portfolio' | 'risk' | 'opportunity' | 'advisor';

export const AGENTS: Record<AgentId, { name: string; role: string }> = {
  chief: { name: 'Chief Market Intelligence', role: 'Coordinates specialists, resolves conflicting signals, writes the final report' },
  research: { name: 'Stock Research', role: 'Business profile, financial statements, analyst view' },
  technical: { name: 'Technical Analysis', role: 'Trend, momentum, volatility, support/resistance, breakouts' },
  fundamental: { name: 'Fundamental Analysis', role: 'Growth, profitability, balance sheet, valuation' },
  news: { name: 'News Intelligence', role: 'Company news, catalysts, unverified-claim flags' },
  sentiment: { name: 'Market Sentiment', role: 'Breadth, sector rotation, volatility, news tone' },
  ml: { name: 'ML Prediction', role: 'Walk-forward validated direction models and price ranges' },
  signal: { name: 'Buy/Sell Signal Intelligence', role: 'Combines evidence into Buy / Hold / Reduce / Exit / No-trade' },
  portfolio: { name: 'Portfolio Management', role: 'P&L, allocation, concentration, drawdown' },
  risk: { name: 'Risk Management', role: 'Volatility, downside, position sizing, risk/reward' },
  opportunity: { name: 'Opportunity Discovery', role: 'Scans the universe and ranks setups on transparent criteria' },
  advisor: { name: 'Personal AI Advisor', role: 'Conversational research assistant grounded in app data' },
};

export interface Evidence { label: string; detail: string; score: number /* -2..+2 */ }
export interface AgentOutput<T> { agent: AgentId; ok: boolean; data?: T; error?: string; ms: number; at: number }

type Listener = (o: AgentOutput<unknown> & { subject: string }) => void;
const listeners: Listener[] = [];
export const onAgentRun = (l: Listener) => { listeners.push(l); return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); }; };

export async function runAgent<T>(agent: AgentId, subject: string, fn: () => Promise<T> | T): Promise<AgentOutput<T>> {
  const t0 = Date.now();
  let out: AgentOutput<T>;
  try { out = { agent, ok: true, data: await fn(), ms: Date.now() - t0, at: Date.now() }; }
  catch (e: any) { out = { agent, ok: false, error: String(e?.message ?? e), ms: Date.now() - t0, at: Date.now() }; }
  listeners.forEach(l => { try { l({ ...(out as AgentOutput<unknown>), subject }); } catch { /* ignore */ } });
  return out;
}

export const sumScore = (ev: Evidence[]) => ev.reduce((s, e) => s + e.score, 0);
export const normScore = (ev: Evidence[]) => (ev.length ? sumScore(ev) / (ev.length * 2) : 0); // -1..1
