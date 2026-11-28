/** Indian Standard Time helpers. NSE/BSE cash session: Mon–Fri 09:15–15:30 IST.
 *  Exchange holidays are not hard-coded; screens also show the provider's own price timestamp. */
const IST_OFFSET_MIN = 330;
export function istParts(d = new Date()) {
  const t = new Date(d.getTime() + (IST_OFFSET_MIN + d.getTimezoneOffset()) * 60_000);
  return { y: t.getFullYear(), m: t.getMonth(), d: t.getDate(), dow: t.getDay(), h: t.getHours(), min: t.getMinutes() };
}
export type Session = 'pre-open' | 'open' | 'closed' | 'weekend';
export function marketSession(d = new Date()): Session {
  const p = istParts(d);
  if (p.dow === 0 || p.dow === 6) return 'weekend';
  const mins = p.h * 60 + p.min;
  if (mins >= 9 * 60 && mins < 9 * 60 + 15) return 'pre-open';
  if (mins >= 9 * 60 + 15 && mins < 15 * 60 + 30) return 'open';
  return 'closed';
}
export function ageLabel(ts: number) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
export const fmtDate = (ts: number) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtDateTime = (ts: number) => new Date(ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
