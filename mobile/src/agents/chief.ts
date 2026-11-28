/**
 * Chief Market Intelligence Agent: orchestrates the specialist agents for one stock,
 * isolates failures, resolves conflicts via the signal agent, and writes the research summary.
 */
import type { ChartData, Fundamentals, Quote } from '../data/types';
import { displaySymbol } from '../data/universe';
import { runAgent, type AgentOutput } from './core';
import { technicalAgent, type TechnicalReport } from './technical';
import { fundamentalAgent, type FundamentalReport } from './fundamental';
import { newsAgent, type NewsReport } from './news';
import { signalAgent, type Signal } from './signal';
import { riskAgent, type RiskReport } from './risk';
import { predict, type PredictionReport } from '../ml/model';
import { getDaily, getFundamentals, getNews, getQuotes, marketSnapshot } from './market';

export interface StockIntel {
  symbol: string; quote?: Quote; daily?: ChartData; fundamentals?: Fundamentals | null;
  technical: AgentOutput<TechnicalReport>; fundamental: AgentOutput<FundamentalReport>; news: AgentOutput<NewsReport>;
  ml: AgentOutput<PredictionReport>; risk: AgentOutput<RiskReport>; signal: AgentOutput<Signal>;
  research: { outlook: string; bullish: string[]; bearish: string[]; risks: string[]; catalysts: string[]; summary: string };
  generatedAt: number; errors: string[];
}

export async function analyzeStock(symbol: string, opts: { withML?: boolean } = {}): Promise<StockIntel> {
  const errors: string[] = [];
  const [qr, dr, fr, nr, ir, mr] = await Promise.allSettled([
    getQuotes([symbol]), getDaily(symbol), getFundamentals(symbol),
    getNews(displaySymbol(symbol), 15), getDaily('^NSEI'), marketSnapshot(),
  ]);
  const quote = qr.status === 'fulfilled' ? qr.value[0] : undefined;
  const daily = dr.status === 'fulfilled' ? dr.value : undefined;
  if (!daily) errors.push(`Price history unavailable: ${(dr as PromiseRejectedResult).reason?.message ?? 'unknown error'}`);
  const fundamentals = fr.status === 'fulfilled' ? fr.value : null;
  if (fr.status === 'rejected' || !fundamentals) errors.push('Fundamentals unavailable from provider right now');
  const newsItems = nr.status === 'fulfilled' ? nr.value : [];
  const nifty = ir.status === 'fulfilled' ? ir.value.candles : undefined;
  const mkt = mr.status === 'fulfilled' ? mr.value : undefined;
  const cs = daily?.candles ?? [];

  const [technical, fundamental, news, risk] = await Promise.all([
    runAgent('technical', symbol, () => technicalAgent(cs)),
    runAgent('fundamental', symbol, () => fundamentalAgent(fundamentals, quote)),
    runAgent('news', symbol, () => newsAgent(newsItems)),
    runAgent('risk', symbol, () => riskAgent(cs, nifty)),
  ]);
  const ml = opts.withML === false
    ? ({ agent: 'ml', ok: false, error: 'skipped', ms: 0, at: Date.now() } as AgentOutput<PredictionReport>)
    : await runAgent('ml', symbol, () => { if (cs.length < 300) throw new Error('Need at least ~300 sessions of history'); return predict(symbol, cs); });
  const signal = await runAgent('signal', symbol, () => signalAgent({
    symbol, tech: technical.data ?? null, fund: fundamental.data ?? null, news: news.data ?? null, ml: ml.data ?? null,
    marketScore: mkt?.sentimentScore, dataAsOf: cs[cs.length - 1]?.t ?? 0,
  }));

  // Research summary (deterministic; the AI advisor can expand on it when an API key is configured)
  const bullish = [...(technical.data?.evidence ?? []), ...(fundamental.data?.evidence ?? [])].filter(e => e.score > 0).sort((a, b) => b.score - a.score).slice(0, 5).map(e => `${e.label}: ${e.detail}`);
  const bearish = [...(technical.data?.evidence ?? []), ...(fundamental.data?.evidence ?? [])].filter(e => e.score < 0).sort((a, b) => a.score - b.score).slice(0, 5).map(e => `${e.label}: ${e.detail}`);
  const risks = [...(risk.data?.notes ?? []), ...(fundamental.data?.deterioration ?? [])];
  if (risk.data) risks.unshift(`Volatility ${(risk.data.annualVol * 100).toFixed(0)}% annualised (${risk.data.level.toLowerCase()} risk); worst day in a year ${(risk.data.worstDay * 100).toFixed(1)}%`);
  const catalysts = [...(news.data?.catalysts ?? []).map(c => `Recent ${c.toLowerCase()} news`)];
  if (fundamentals?.earningsDate && fundamentals.earningsDate > Date.now()) catalysts.unshift(`Results expected around ${new Date(fundamentals.earningsDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`);
  const sig = signal.data;
  const outlook = !sig ? 'Unavailable' : sig.type === 'Potential Buy' ? 'Positive' : sig.type === 'Hold' ? (sig.composite > 0.2 ? 'Mildly positive' : 'Neutral') : sig.type === 'No trade' ? 'Unclear / mixed' : 'Negative';
  const name = quote?.name ?? displaySymbol(symbol);
  const summary = [
    technical.data
      ? `${name} is in a ${technical.data.trend.toLowerCase()} phase (trend strength: ${technical.data.trendStrength.toLowerCase()}), ${technical.data.momentum}.`
      : `${name}: the price trend could not be assessed.`,
    fundamental.data && fundamental.data.strength !== 'Unknown' ? `Fundamentals look ${fundamental.data.strength.toLowerCase()} and the stock appears ${fundamental.data.valuation.toLowerCase()} (${fundamental.data.valuationNote}).` : 'Fundamental data was not available for a full assessment.',
    news.data?.evidence ? `News flow: ${news.data.evidence.detail}.` : 'No recent company news was found.',
    sig ? `Combined research signal: ${sig.type}${sig.type !== 'No trade' ? ` with ${sig.confidence}% confidence` : ''}.` : '',
  ].join(' ');
  return { symbol, quote, daily, fundamentals, technical, fundamental, news, ml, risk, signal, research: { outlook, bullish, bearish, risks, catalysts, summary }, generatedAt: Date.now(), errors };
}
