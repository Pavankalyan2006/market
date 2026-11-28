export const inr = (x?: number, dp = 2) => x == null || !isFinite(x) ? '—' : '₹' + x.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp });
export const num = (x?: number, dp = 2) => x == null || !isFinite(x) ? '—' : x.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp });
export const pct = (x?: number, dp = 2, sign = true) => x == null || !isFinite(x) ? '—' : `${sign && x > 0 ? '+' : ''}${x.toFixed(dp)}%`;
export const ratioPct = (x?: number, dp = 1) => x == null || !isFinite(x) ? '—' : `${(x * 100).toFixed(dp)}%`;
export function crore(x?: number) {
  if (x == null || !isFinite(x)) return '—';
  const cr = x / 1e7;
  if (Math.abs(cr) >= 1e5) return `₹${(cr / 1e5).toFixed(2)} L Cr`;
  if (Math.abs(cr) >= 1) return `₹${cr.toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`;
  return inr(x, 0);
}
export const compact = (x?: number) => x == null || !isFinite(x) ? '—' : x >= 1e7 ? `${(x / 1e7).toFixed(2)} Cr` : x >= 1e5 ? `${(x / 1e5).toFixed(2)} L` : Math.round(x).toLocaleString('en-IN');
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
