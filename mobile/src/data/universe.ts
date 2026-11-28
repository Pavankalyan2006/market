/**
 * Reference universe used for market breadth, movers, sector heat-map and scanning.
 * Sector labels are MarketMind's own grouping. Index membership changes over time —
 * any NSE/BSE symbol can still be opened through search.
 */
export interface UniverseItem { symbol: string; name: string; sector: string; cap: 'Large' | 'Mid'; n50?: boolean }

const L = (symbol: string, name: string, sector: string): UniverseItem => ({ symbol: symbol + '.NS', name, sector, cap: 'Large', n50: true });
const M = (symbol: string, name: string, sector: string): UniverseItem => ({ symbol: symbol + '.NS', name, sector, cap: 'Mid' });

export const UNIVERSE: UniverseItem[] = [
  L('RELIANCE', 'Reliance Industries', 'Energy'), L('ONGC', 'Oil & Natural Gas Corp', 'Energy'), L('NTPC', 'NTPC', 'Power'), L('POWERGRID', 'Power Grid Corp', 'Power'),
  L('COALINDIA', 'Coal India', 'Metals & Mining'), L('BPCL', 'Bharat Petroleum', 'Energy'),
  L('HDFCBANK', 'HDFC Bank', 'Banks'), L('ICICIBANK', 'ICICI Bank', 'Banks'), L('SBIN', 'State Bank of India', 'Banks'), L('KOTAKBANK', 'Kotak Mahindra Bank', 'Banks'),
  L('AXISBANK', 'Axis Bank', 'Banks'), L('INDUSINDBK', 'IndusInd Bank', 'Banks'),
  L('BAJFINANCE', 'Bajaj Finance', 'Financial Services'), L('BAJAJFINSV', 'Bajaj Finserv', 'Financial Services'), L('SHRIRAMFIN', 'Shriram Finance', 'Financial Services'),
  L('HDFCLIFE', 'HDFC Life Insurance', 'Insurance'), L('SBILIFE', 'SBI Life Insurance', 'Insurance'), L('JIOFIN', 'Jio Financial Services', 'Financial Services'),
  L('TCS', 'Tata Consultancy Services', 'IT'), L('INFY', 'Infosys', 'IT'), L('HCLTECH', 'HCL Technologies', 'IT'), L('WIPRO', 'Wipro', 'IT'), L('TECHM', 'Tech Mahindra', 'IT'),
  L('BHARTIARTL', 'Bharti Airtel', 'Telecom'),
  L('HINDUNILVR', 'Hindustan Unilever', 'FMCG'), L('ITC', 'ITC', 'FMCG'), L('NESTLEIND', 'Nestle India', 'FMCG'), L('TATACONSUM', 'Tata Consumer Products', 'FMCG'),
  L('ASIANPAINT', 'Asian Paints', 'Consumer'), L('TITAN', 'Titan Company', 'Consumer'), L('TRENT', 'Trent', 'Consumer'),
  L('MARUTI', 'Maruti Suzuki', 'Auto'), L('M&M', 'Mahindra & Mahindra', 'Auto'), L('TATAMOTORS', 'Tata Motors', 'Auto'), L('BAJAJ-AUTO', 'Bajaj Auto', 'Auto'),
  L('EICHERMOT', 'Eicher Motors', 'Auto'), L('HEROMOTOCO', 'Hero MotoCorp', 'Auto'),
  L('SUNPHARMA', 'Sun Pharmaceutical', 'Pharma & Healthcare'), L('DRREDDY', 'Dr Reddys Laboratories', 'Pharma & Healthcare'), L('CIPLA', 'Cipla', 'Pharma & Healthcare'),
  L('APOLLOHOSP', 'Apollo Hospitals', 'Pharma & Healthcare'),
  L('LT', 'Larsen & Toubro', 'Capital Goods'), L('BEL', 'Bharat Electronics', 'Capital Goods'),
  L('ULTRACEMCO', 'UltraTech Cement', 'Cement'), L('GRASIM', 'Grasim Industries', 'Cement'),
  L('TATASTEEL', 'Tata Steel', 'Metals & Mining'), L('JSWSTEEL', 'JSW Steel', 'Metals & Mining'), L('HINDALCO', 'Hindalco Industries', 'Metals & Mining'),
  L('ADANIENT', 'Adani Enterprises', 'Diversified'), L('ADANIPORTS', 'Adani Ports & SEZ', 'Infrastructure'),
  M('DMART', 'Avenue Supermarts', 'Consumer'), M('PIDILITIND', 'Pidilite Industries', 'Chemicals'), M('SIEMENS', 'Siemens', 'Capital Goods'),
  M('HAL', 'Hindustan Aeronautics', 'Capital Goods'), M('IRCTC', 'IRCTC', 'Services'), M('DLF', 'DLF', 'Real Estate'), M('GODREJCP', 'Godrej Consumer', 'FMCG'),
  M('DABUR', 'Dabur India', 'FMCG'), M('VEDL', 'Vedanta', 'Metals & Mining'), M('TATAPOWER', 'Tata Power', 'Power'), M('ADANIGREEN', 'Adani Green Energy', 'Power'),
  M('BANKBARODA', 'Bank of Baroda', 'Banks'), M('PNB', 'Punjab National Bank', 'Banks'), M('CANBK', 'Canara Bank', 'Banks'), M('IDFCFIRSTB', 'IDFC First Bank', 'Banks'),
  M('CHOLAFIN', 'Cholamandalam Investment', 'Financial Services'), M('LICI', 'Life Insurance Corp', 'Insurance'), M('ICICIGI', 'ICICI Lombard', 'Insurance'),
  M('LTIM', 'LTIMindtree', 'IT'), M('PERSISTENT', 'Persistent Systems', 'IT'), M('COFORGE', 'Coforge', 'IT'), M('MPHASIS', 'Mphasis', 'IT'),
  M('ZYDUSLIFE', 'Zydus Lifesciences', 'Pharma & Healthcare'), M('LUPIN', 'Lupin', 'Pharma & Healthcare'), M('DIVISLAB', 'Divis Laboratories', 'Pharma & Healthcare'),
  M('TVSMOTOR', 'TVS Motor', 'Auto'), M('ASHOKLEY', 'Ashok Leyland', 'Auto'), M('BOSCHLTD', 'Bosch', 'Auto'),
  M('HAVELLS', 'Havells India', 'Consumer'), M('VOLTAS', 'Voltas', 'Consumer'), M('POLYCAB', 'Polycab India', 'Capital Goods'),
  M('ABB', 'ABB India', 'Capital Goods'), M('BHEL', 'BHEL', 'Capital Goods'), M('IOC', 'Indian Oil Corp', 'Energy'), M('GAIL', 'GAIL India', 'Energy'),
  M('AMBUJACEM', 'Ambuja Cements', 'Cement'), M('SHREECEM', 'Shree Cement', 'Cement'), M('INDIGO', 'InterGlobe Aviation', 'Services'),
  M('NAUKRI', 'Info Edge', 'Services'), M('ETERNAL', 'Eternal (Zomato)', 'Services'), M('PAYTM', 'One 97 Communications', 'Financial Services'),
  M('INDHOTEL', 'Indian Hotels', 'Services'), M('IRFC', 'Indian Railway Finance', 'Financial Services'), M('RECLTD', 'REC', 'Financial Services'), M('PFC', 'Power Finance Corp', 'Financial Services'),
];

export const INDICES = [
  { symbol: '^NSEI', name: 'NIFTY 50' },
  { symbol: '^NSEBANK', name: 'NIFTY BANK' },
  { symbol: '^BSESN', name: 'SENSEX' },
  { symbol: '^NSMIDCP', name: 'NIFTY NEXT 50' },
  { symbol: 'NIFTY_MIDCAP_100.NS', name: 'NIFTY MIDCAP 100' },
  { symbol: '^INDIAVIX', name: 'INDIA VIX' },
];

export const SECTORS = Array.from(new Set(UNIVERSE.map(u => u.sector))).sort();
export const universeBySymbol: Record<string, UniverseItem> = Object.fromEntries(UNIVERSE.map(u => [u.symbol, u]));
export const displaySymbol = (s: string) => s.replace(/\.(NS|BO)$/, '');
