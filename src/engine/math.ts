// ریاضی پایه؛ معنای توابع با pandas/numpy یکی است (آزمون برابری در test/parity.test.ts)
export type Num = number | null;
export const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
export const pos = (x: unknown): x is number => ok(x) && x > 0;
const f = (a: readonly Num[]) => a.filter(ok) as number[];
export const sum = (a: readonly Num[]) => f(a).reduce((s, x) => s + x, 0);
export const mean = (a: readonly Num[]) => { const v = f(a); return v.length ? sum(v) / v.length : null; };
export const std = (a: readonly Num[]) => {
  const v = f(a); if (v.length < 2) return null;
  const m = sum(v) / v.length; return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1));
};
export const quantile = (a: readonly Num[], q: number) => {
  const v = f(a).sort((x, y) => x - y); if (!v.length) return null;
  const i = (v.length - 1) * q, lo = Math.floor(i); return v[lo] + (v[Math.min(lo + 1, v.length - 1)] - v[lo]) * (i - lo);
};
export const median = (a: readonly Num[]) => quantile(a, 0.5);
export const clip = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const pctChange = (a: readonly Num[]): Num[] => a.map((x, i) => (i && ok(x) && ok(a[i - 1]) && a[i - 1] !== 0 ? x / (a[i - 1] as number) - 1 : null));
export const logRet = (a: readonly Num[]): Num[] => a.map((x, i) => (i && pos(x) && pos(a[i - 1]) ? Math.log(x / (a[i - 1] as number)) : null));
export const rollSum = (a: readonly Num[], n: number): Num[] => a.map((_, i) => { if (i < n - 1) return null; const w = a.slice(i - n + 1, i + 1); return w.every(ok) ? sum(w) : null; });
/** رتبه صدکی مثل Series.rank(pct=True) (میانگین برای برابرها) */
export const rankPct = (a: number[]) => a.map((x) => (a.filter((y) => y < x).length + (a.filter((y) => y === x).length + 1) / 2) / a.length);
export const cov = (a: number[], b: number[]) => { const ma = mean(a)!, mb = mean(b)!; return a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0) / (a.length - 1); };

export type Series = { d: string[]; v: number[] };
export type Panel = { dates: string[]; cols: Record<string, Num[]> };
export function panel(s: Record<string, Series>): Panel {
  const dates = [...new Set(Object.values(s).flatMap((x) => x.d))].sort();
  const at = new Map(dates.map((d, i) => [d, i]));
  const cols: Record<string, Num[]> = {};
  for (const [k, x] of Object.entries(s)) { const c: Num[] = new Array(dates.length).fill(null); x.d.forEach((d, i) => { c[at.get(d)!] = x.v[i]; }); cols[k] = c; }
  return { dates, cols };
}
export const ffill = (a: readonly Num[]): Num[] => { let l: Num = null; return a.map((x) => (ok(x) ? (l = x) : l)); };

// ---------- بلک-شولز (نرخ پیوسته، زمان به سال) ----------
export function cdf(x: number): number {
  // Hart/West، خطا زیر 1e-15
  const a = Math.abs(x); let c: number;
  if (a > 37) c = 0;
  else {
    const e = Math.exp(-a * a / 2);
    if (a < 7.07106781186547) {
      let b = 3.52624965998911e-2 * a + 0.700383064443688; b = b * a + 6.37396220353165; b = b * a + 33.912866078383; b = b * a + 112.079291497871; b = b * a + 221.213596169931; b = b * a + 220.206867912376;
      c = e * b;
      b = 8.83883476483184e-2 * a + 1.75566716318264; b = b * a + 16.064177579207; b = b * a + 86.7807322029461; b = b * a + 296.564248779674; b = b * a + 637.333633378831; b = b * a + 793.826512519948; b = b * a + 440.413735824752;
      c /= b;
    } else { let b = a + 0.65; b = a + 4 / b; b = a + 3 / b; b = a + 2 / b; b = a + 1 / b; c = e / b / 2.506628274631; }
  }
  return x > 0 ? 1 - c : c;
}
export type Kind = "call" | "put";
const MIN_T = 1 / 365;
const d1of = (s: number, k: number, t: number, r: number, v: number) => (Math.log(s / k) + (r + 0.5 * v * v) * t) / (v * Math.sqrt(t));
export function bsm(kind: Kind, s: number, k: number, t0: number, r: number, v: number): number {
  if (v <= 0) { const x = s - k * Math.exp(-r * Math.max(t0, 0)); return Math.max(kind === "call" ? x : -x, 0); }
  const t = Math.max(t0, MIN_T), d1 = d1of(s, k, t, r, v), d2 = d1 - v * Math.sqrt(t), D = Math.exp(-r * t);
  return kind === "call" ? s * cdf(d1) - k * D * cdf(d2) : k * D * cdf(-d2) - s * cdf(-d1);
}
export const delta = (kind: Kind, s: number, k: number, t: number, r: number, v: number) => { const c = cdf(d1of(s, k, Math.max(t, MIN_T), r, v)); return kind === "call" ? c : c - 1; };
export function impliedVol(kind: Kind, p: Num, s: number, k: number, t0: number, r: number): Num {
  if (!pos(p) || !pos(s) || !pos(k)) return null;
  const t = Math.max(t0, MIN_T), D = k * Math.exp(-r * t);
  const lo = Math.max(kind === "call" ? s - D : D - s, 0), hi = kind === "call" ? s : D;
  if (p <= lo + 1e-9 || p >= hi) return null;
  let a = 1e-4, b = 6; if (bsm(kind, s, k, t, r, a) > p || bsm(kind, s, k, t, r, b) < p) return null;
  for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (bsm(kind, s, k, t, r, m) < p) a = m; else b = m; }
  return (a + b) / 2;
}
