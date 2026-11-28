import type { MarketDataProvider } from './types';
import { yahooProvider } from './yahoo';
export * from './types';

/** Provider registry. Add a licensed vendor adapter here and switch `active` — nothing else changes. */
const providers: Record<string, MarketDataProvider> = { yahoo: yahooProvider };
let active = 'yahoo';
export const market = (): MarketDataProvider => providers[active];
export const setProvider = (id: string) => { if (providers[id]) active = id; };
export const listProviders = () => Object.values(providers);
