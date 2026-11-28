/** Personal AI research assistant: runs on the MarketMind backend (Gemini + server-side tools). */
import { backend } from './backend';
import { computeHoldings, usePortfolio } from '../store';

export interface AdvisorTurn { role: 'user' | 'assistant'; text: string }

/** Sends the conversation to the backend. Holdings are included only when the user opts in for this message. */
export async function askAdvisor(history: AdvisorTurn[], opts: { sharePortfolio?: boolean } = {}) {
  const portfolio = opts.sharePortfolio
    ? computeHoldings(usePortfolio.getState().txns).filter(h => h.qty > 0).map(h => ({ symbol: h.symbol, qty: h.qty, avg_cost: Math.round(h.avgCost * 100) / 100 }))
    : undefined;
  return backend.chat(history.slice(-12), portfolio);
}
