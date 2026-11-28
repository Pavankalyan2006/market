export type Exchange = 'NSE' | 'BSE' | 'INDEX' | 'OTHER';

export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }

export interface Quote {
  symbol: string;            // provider symbol, e.g. RELIANCE.NS
  name: string;
  exchange: Exchange;
  currency: string;
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  open?: number;
  dayHigh?: number;
  dayLow?: number;
  volume?: number;
  avgVolume?: number;
  week52High?: number;
  week52Low?: number;
  marketCap?: number;
  pe?: number;
  pb?: number;
  eps?: number;
  dividendYield?: number;
  earningsDate?: number;
  /** epoch ms of the last price update reported by the provider */
  asOf: number;
  /** provider says whether data is real-time or delayed */
  delayMinutes: number;
  source: string;
}

export interface ChartData { symbol: string; candles: Candle[]; meta: Partial<Quote>; interval: string; source: string; fetchedAt: number }

export interface NewsItem { id: string; title: string; publisher: string; link: string; time: number; tickers?: string[]; tone?: number }

export interface SearchHit { symbol: string; name: string; exchange: Exchange; type: string }

export interface Fundamentals {
  sector?: string; industry?: string; summary?: string; website?: string; employees?: number;
  marketCap?: number; pe?: number; forwardPe?: number; pb?: number; eps?: number; dividendYield?: number; beta?: number;
  revenueGrowth?: number; earningsGrowth?: number; operatingMargin?: number; profitMargin?: number;
  roe?: number; roa?: number; debtToEquity?: number; currentRatio?: number; freeCashflow?: number; operatingCashflow?: number;
  totalRevenue?: number; totalCash?: number; totalDebt?: number;
  targetMean?: number; recommendation?: string; analystCount?: number;
  insidersPct?: number; institutionsPct?: number;
  quarterly?: { date: string; revenue?: number; netIncome?: number }[];
  annual?: { date: string; revenue?: number; netIncome?: number; operatingIncome?: number }[];
  earningsDate?: number;
  source: string; fetchedAt: number;
}

export type Range = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | '3Y' | '5Y';

/** Every data provider implements this, so one can be swapped for another without touching the app. */
export interface MarketDataProvider {
  id: string;
  label: string;
  licenceNote: string;
  quotes(symbols: string[]): Promise<Quote[]>;
  chart(symbol: string, range: Range | { range: string; interval: string }): Promise<ChartData>;
  search(query: string): Promise<SearchHit[]>;
  news(query: string, count?: number): Promise<NewsItem[]>;
  fundamentals(symbol: string): Promise<Fundamentals | null>;
}
