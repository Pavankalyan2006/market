import type { Candle, ChartData, Exchange, Fundamentals, MarketDataProvider, NewsItem, Quote, Range, SearchHit } from './types';

/**
 * Yahoo Finance public endpoints — personal-use development provider.
 * NOT licensed for redistribution: replace with a licensed vendor adapter (see docs/ENVIRONMENT_DISCOVERY.md §5)
 * before giving the app to anyone else.
 */
const Q1 = 'https://query1.finance.yahoo.com';
const Q2 = 'https://query2.finance.yahoo.com';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** GET with retry/backoff on rate limits and transient errors; alternates query1/query2 hosts. */
async function getJSON(url: string, timeoutMs = 15000): Promise<any> {
  let lastErr: any;
  for (let attempt = 0; attempt < 3; attempt++) {
    const u = attempt % 2 === 1 ? url.replace('://query1.', '://query2.') : url;
    try { return await getJSONOnce(u, timeoutMs); }
    catch (e: any) {
      lastErr = e;
      const retryable = /rate limit|timed out|error 5\d\d|Network request failed/i.test(String(e?.message));
      if (!retryable) throw e;
      await sleep(800 * 2 ** attempt + Math.random() * 400);
    }
  }
  throw lastErr;
}

async function getJSONOnce(url: string, timeoutMs: number): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl.signal, credentials: 'include' });
    if (r.status === 429) throw new Error('Data provider rate limit — try again in a minute');
    if (!r.ok) throw new Error(`Data provider error ${r.status}`);
    return await r.json();
  } catch (e: any) {
    if (e?.name === 'AbortError') throw new Error('Data request timed out — check your connection');
    throw e;
  } finally { clearTimeout(t); }
}

// ---- crumb (needed for quote batch + fundamentals). Cookie is kept by the native HTTP cookie jar. ----
let crumb: string | null = null;
let crumbAt = 0;
async function getCrumb(force = false): Promise<string | null> {
  if (crumb && !force && Date.now() - crumbAt < 30 * 60_000) return crumb;
  try {
    await fetch('https://fc.yahoo.com', { credentials: 'include' }).catch(() => undefined);
    const r = await fetch(`${Q1}/v1/test/getcrumb`, { credentials: 'include' });
    const txt = (await r.text()).trim();
    if (r.ok && txt && txt.length < 40 && !txt.startsWith('<') && !txt.includes(' ')) { crumb = txt; crumbAt = Date.now(); return crumb; }
  } catch { /* fall through */ }
  return null;
}

export function exchangeOf(sym: string): Exchange {
  if (sym.startsWith('^') || sym.startsWith('NIFTY_')) return 'INDEX';
  if (sym.endsWith('.NS')) return 'NSE';
  if (sym.endsWith('.BO')) return 'BSE';
  return 'OTHER';
}

const num = (x: any): number | undefined => (typeof x === 'number' && isFinite(x) ? x : typeof x?.raw === 'number' ? x.raw : undefined);

function rangeParams(r: Range | { range: string; interval: string }) {
  if (typeof r !== 'string') return r;
  switch (r) {
    case '1D': return { range: '1d', interval: '5m' };
    case '1W': return { range: '5d', interval: '15m' };
    case '1M': return { range: '1mo', interval: '1d' };
    case '3M': return { range: '3mo', interval: '1d' };
    case '6M': return { range: '6mo', interval: '1d' };
    case '1Y': return { range: '1y', interval: '1d' };
    case '3Y': return { range: '3y', interval: '1wk' };
    case '5Y': return { range: '5y', interval: '1wk' };
  }
}

function quoteFromV7(x: any): Quote {
  const price = num(x.regularMarketPrice) ?? 0;
  const prev = num(x.regularMarketPreviousClose) ?? price;
  return {
    symbol: x.symbol, name: x.longName || x.shortName || x.symbol, exchange: exchangeOf(x.symbol), currency: x.currency || 'INR',
    price, prevClose: prev, change: price - prev, changePct: prev ? ((price - prev) / prev) * 100 : 0,
    open: num(x.regularMarketOpen), dayHigh: num(x.regularMarketDayHigh), dayLow: num(x.regularMarketDayLow),
    volume: num(x.regularMarketVolume), avgVolume: num(x.averageDailyVolume3Month),
    week52High: num(x.fiftyTwoWeekHigh), week52Low: num(x.fiftyTwoWeekLow), marketCap: num(x.marketCap),
    pe: num(x.trailingPE), pb: num(x.priceToBook), eps: num(x.epsTrailingTwelveMonths),
    dividendYield: num(x.trailingAnnualDividendYield) != null ? (num(x.trailingAnnualDividendYield) as number) * 100 : undefined,
    earningsDate: num(x.earningsTimestamp) ? (num(x.earningsTimestamp) as number) * 1000 : undefined,
    asOf: (num(x.regularMarketTime) ?? Date.now() / 1000) * 1000,
    delayMinutes: typeof x.exchangeDataDelayedBy === 'number' ? x.exchangeDataDelayedBy : 15,
    source: 'Yahoo Finance (unofficial)',
  };
}

function quoteFromChartMeta(sym: string, m: any): Quote {
  const price = num(m.regularMarketPrice) ?? 0;
  const prev = num(m.chartPreviousClose) ?? num(m.previousClose) ?? price;
  return {
    symbol: sym, name: m.longName || m.shortName || sym, exchange: exchangeOf(sym), currency: m.currency || 'INR',
    price, prevClose: prev, change: price - prev, changePct: prev ? ((price - prev) / prev) * 100 : 0,
    dayHigh: num(m.regularMarketDayHigh), dayLow: num(m.regularMarketDayLow), volume: num(m.regularMarketVolume),
    week52High: num(m.fiftyTwoWeekHigh), week52Low: num(m.fiftyTwoWeekLow),
    asOf: (num(m.regularMarketTime) ?? Date.now() / 1000) * 1000, delayMinutes: 15, source: 'Yahoo Finance (unofficial)',
  };
}

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

export const yahooProvider: MarketDataProvider = {
  id: 'yahoo',
  label: 'Yahoo Finance (unofficial, ~15 min delayed)',
  licenceNote: 'Personal use only. Not licensed for redistribution. Replace with a licensed NSE/BSE vendor before sharing the app.',

  async quotes(symbols) {
    if (!symbols.length) return [];
    const c = await getCrumb();
    if (c) {
      try {
        const out: Quote[] = [];
        for (const part of chunk(symbols, 50)) {
          const j = await getJSON(`${Q1}/v7/finance/quote?symbols=${encodeURIComponent(part.join(','))}&crumb=${encodeURIComponent(c)}`);
          for (const x of j?.quoteResponse?.result ?? []) if (num(x.regularMarketPrice) != null) out.push(quoteFromV7(x));
        }
        if (out.length) return out;
      } catch { crumb = null; }
    }
    // fallback: spark (no crumb) — price/prev close only
    const out: Quote[] = [];
    for (const part of chunk(symbols, 20)) {
      const j = await getJSON(`${Q1}/v7/finance/spark?symbols=${encodeURIComponent(part.join(','))}&range=1d&interval=1d`);
      for (const r of j?.spark?.result ?? []) {
        const m = r?.response?.[0]?.meta; if (m) out.push(quoteFromChartMeta(r.symbol, m));
      }
    }
    return out;
  },

  async chart(symbol, r) {
    const p = rangeParams(r);
    const j = await getJSON(`${Q1}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${p.range}&interval=${p.interval}&includePrePost=false&events=div%2Csplits`);
    const res = j?.chart?.result?.[0];
    if (!res) throw new Error(j?.chart?.error?.description || `No price data for ${symbol}`);
    const q = res.indicators?.quote?.[0] ?? {};
    const ts: number[] = res.timestamp ?? [];
    const adj: (number | null)[] | undefined = res.indicators?.adjclose?.[0]?.adjclose;
    const candles: Candle[] = [];
    for (let i = 0; i < ts.length; i++) {
      const c = q.close?.[i];
      if (c == null || q.open?.[i] == null) continue;
      // adjust OHLC for splits/bonus/dividends using adjclose ratio (daily+ intervals)
      const k = adj && adj[i] != null && c ? (adj[i] as number) / c : 1;
      candles.push({ t: ts[i] * 1000, o: q.open[i] * k, h: q.high[i] * k, l: q.low[i] * k, c: c * k, v: q.volume?.[i] ?? 0 });
    }
    return { symbol, candles, meta: quoteFromChartMeta(symbol, res.meta), interval: p.interval, source: 'Yahoo Finance (unofficial)', fetchedAt: Date.now() };
  },

  async search(query) {
    const j = await getJSON(`${Q1}/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=15&newsCount=0&enableFuzzyQuery=true`);
    return (j?.quotes ?? [])
      .filter((x: any) => x.symbol && (x.symbol.endsWith('.NS') || x.symbol.endsWith('.BO') || x.symbol.startsWith('^')))
      .map((x: any) => ({ symbol: x.symbol, name: x.longname || x.shortname || x.symbol, exchange: exchangeOf(x.symbol), type: x.quoteType || 'EQUITY' }));
  },

  async news(query, count = 10) {
    const j = await getJSON(`${Q1}/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=0&newsCount=${count}`);
    return (j?.news ?? []).map((n: any) => ({
      id: n.uuid || n.link, title: n.title, publisher: n.publisher || 'Unknown', link: n.link,
      time: (n.providerPublishTime ?? 0) * 1000, tickers: n.relatedTickers,
    }));
  },

  async fundamentals(symbol) {
    const modules = 'assetProfile,summaryDetail,defaultKeyStatistics,financialData,majorHoldersBreakdown,incomeStatementHistory,incomeStatementHistoryQuarterly,calendarEvents';
    for (let attempt = 0; attempt < 2; attempt++) {
      const c = await getCrumb(attempt > 0);
      if (!c) return null;
      try {
        const j = await getJSON(`${Q2}/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${modules}&crumb=${encodeURIComponent(c)}`);
        const r = j?.quoteSummary?.result?.[0];
        if (!r) return null;
        const ap = r.assetProfile ?? {}, sd = r.summaryDetail ?? {}, ks = r.defaultKeyStatistics ?? {}, fd = r.financialData ?? {}, mh = r.majorHoldersBreakdown ?? {};
        const ed = r.calendarEvents?.earnings?.earningsDate?.[0];
        return {
          sector: ap.sector, industry: ap.industry, summary: ap.longBusinessSummary, website: ap.website, employees: ap.fullTimeEmployees,
          marketCap: num(sd.marketCap), pe: num(sd.trailingPE), forwardPe: num(sd.forwardPE) ?? num(ks.forwardPE), pb: num(ks.priceToBook),
          eps: num(ks.trailingEps), dividendYield: num(sd.dividendYield) != null ? (num(sd.dividendYield) as number) * 100 : undefined, beta: num(sd.beta),
          revenueGrowth: num(fd.revenueGrowth), earningsGrowth: num(fd.earningsGrowth), operatingMargin: num(fd.operatingMargins), profitMargin: num(fd.profitMargins),
          roe: num(fd.returnOnEquity), roa: num(fd.returnOnAssets), debtToEquity: num(fd.debtToEquity), currentRatio: num(fd.currentRatio),
          freeCashflow: num(fd.freeCashflow), operatingCashflow: num(fd.operatingCashflow), totalRevenue: num(fd.totalRevenue), totalCash: num(fd.totalCash), totalDebt: num(fd.totalDebt),
          targetMean: num(fd.targetMeanPrice), recommendation: fd.recommendationKey, analystCount: num(fd.numberOfAnalystOpinions),
          insidersPct: num(mh.insidersPercentHeld), institutionsPct: num(mh.institutionsPercentHeld),
          quarterly: (r.incomeStatementHistoryQuarterly?.incomeStatementHistory ?? []).map((s: any) => ({ date: s.endDate?.fmt, revenue: num(s.totalRevenue), netIncome: num(s.netIncome) })),
          annual: (r.incomeStatementHistory?.incomeStatementHistory ?? []).map((s: any) => ({ date: s.endDate?.fmt, revenue: num(s.totalRevenue), netIncome: num(s.netIncome), operatingIncome: num(s.operatingIncome) })),
          earningsDate: num(ed) ? (num(ed) as number) * 1000 : undefined,
          source: 'Yahoo Finance (unofficial)', fetchedAt: Date.now(),
        } as Fundamentals;
      } catch (e: any) {
        if (attempt === 1) throw e;
      }
    }
    return null;
  },
};
