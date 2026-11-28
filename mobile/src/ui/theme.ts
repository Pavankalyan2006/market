import { useColorScheme } from 'react-native';
import { useSettings } from '../store';

const dark = {
  mode: 'dark' as 'dark' | 'light',
  bg: '#0B0E14', card: '#141924', card2: '#1B2130', line: '#252C3B', text: '#E8ECF3', mute: '#8A94A7', faint: '#5B6578',
  accent: '#5B8CFF', accentText: '#071226', up: '#1DB97A', down: '#F0525B', warn: '#E8B931',
  upBg: 'rgba(29,185,122,0.14)', downBg: 'rgba(240,82,91,0.14)', warnBg: 'rgba(232,185,49,0.14)', accentBg: 'rgba(91,140,255,0.14)',
  chart: { sma20: '#38BDF8', sma50: '#F59E0B', sma200: '#A78BFA', vwap: '#F472B6', grid: '#1E2533' },
};
const light: typeof dark = {
  mode: 'light', bg: '#F5F7FB', card: '#FFFFFF', card2: '#EEF1F7', line: '#DFE4EE', text: '#0F1726', mute: '#5D6880', faint: '#8F99AD',
  accent: '#2F6BFF', accentText: '#FFFFFF', up: '#0E9F63', down: '#D93945', warn: '#B98900',
  upBg: 'rgba(14,159,99,0.10)', downBg: 'rgba(217,57,69,0.10)', warnBg: 'rgba(185,137,0,0.12)', accentBg: 'rgba(47,107,255,0.10)',
  chart: { sma20: '#0284C7', sma50: '#D97706', sma200: '#7C3AED', vwap: '#DB2777', grid: '#E8ECF3' },
};
export type Theme = typeof dark;

export function useTheme(): Theme {
  const pref = useSettings(s => s.theme);
  const sys = useColorScheme();
  const mode = pref === 'system' ? (sys === 'light' ? 'light' : 'dark') : pref;
  return mode === 'light' ? light : dark;
}
export const changeColor = (t: Theme, x?: number) => (x == null || Math.abs(x) < 1e-9 ? t.mute : x > 0 ? t.up : t.down);
export const signalColor = (t: Theme, type?: string) => !type ? t.mute : type.includes('Buy') ? t.up : type === 'Exit' || type === 'Reduce' ? t.down : type === 'Hold' ? t.warn : t.mute;
