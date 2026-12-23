// گردش بین صندوق‌های درآمد ثابت.
// سه منبع ممکن سود: بازده پایدارتر، الگوی روز هفته (روز تخصیص سود)، و عقب‌ماندن موقت قیمت از مسیر خودش.
// همه ضریب‌ها فقط از گذشته؛ تصمیم با پایانی t، اجرا با پایانی t+1. سقف نظری = کسی که آینده را می‌داند، پس از همان هزینه.
import { bootP } from "./allocate";
import { Num, Series, clip, mean, median, ok, panel, quantile, std } from "./math";
import { fundFee } from "./rules";
const LOOK = 60, MAXK = 10, DAY = 245;
const dow = (d: string) => new Date(d + "T00:00:00Z").getUTCDay();
/** روز معاملاتی بعدی (شنبه تا چهارشنبه)؛ تعطیلی رسمی از قبل معلوم نیست */
const nextDow = (w: number, k: number) => { for (let i = 0; i < k; i++) { w = (w + 1) % 7; while (w === 4 || w === 5) w = (w + 1) % 7; } return w; };
type P = { d: string[]; s: string[]; r: Num[][]; w: number[] };
export function hopPanel(h: Record<string, Series>): P {
  const S = Object.keys(h).filter((s) => { const v = h[s].v; if (v.length < 120) return false; const r = v.slice(-250).map((x, i, a) => (i ? Math.log(x / a[i - 1]) : 0)); return (std(r) ?? 1) * Math.sqrt(DAY) < 0.05 && mean(r)! > 0; });
  const p = panel(Object.fromEntries(S.map((s) => [s, h[s]]))); return { d: p.dates, s: S, w: p.dates.map(dow), r: S.map((s) => p.cols[s].map((x, t, a) => (t && ok(x) && ok(a[t - 1]) && x > 0 ? clip(Math.log(x / a[t - 1]!), -0.01, 0.01) : null))) };
}
type Fit = { carry: number[]; gap: number[]; eff: number[][]; phi: number; n: number[] };
/** برآورد تا پایان روز t */
function fit(p: P, t: number, phi: number): Fit {
  const N = p.s.length, carry: number[] = [], gap: number[] = [], eff: number[][] = [], n: number[] = [];
  for (let i = 0; i < N; i++) {
    const a = p.r[i], x: number[] = []; for (let k = Math.max(1, t - LOOK + 1); k <= t; k++) if (ok(a[k])) x.push(a[k]!); n.push(ok(a[t]) ? x.length : 0);
    const lo = quantile(x, 0.1) ?? 0, hi = quantile(x, 0.9) ?? 0, c = mean(x.map((y) => clip(y, lo, hi))) ?? 0; carry.push(c);
    // فاصله از مسیر خود: جمع انحراف‌ها در ۲۰ روز، منهای میانگین همان مسیر
    let s = 0; const path: number[] = []; for (const y of x.slice(-20)) path.push((s += y - (mean(x) ?? 0))); gap.push(path.length ? s - mean(path)! : 0);
    const E = new Array(7).fill(0), q = new Array(7).fill(0), m = new Array(7).fill(0); let all = 0, z = 0; for (let k = Math.max(1, t - 244); k <= t; k++) if (ok(a[k])) { q[p.w[k]]++; m[p.w[k]] += a[k]!; all += a[k]!; z++; } for (let w = 0; w < 7; w++) if (q[w]) E[w] = (m[w] / q[w] - all / z) * (q[w] / (q[w] + 15)); eff.push(E);
  }
  const mc = median(carry.filter((_, i) => n[i] >= 30)) ?? 0; return { carry: carry.map((c, i) => mc + (n[i] / (n[i] + 30)) * (c - mc)), gap, eff, phi, n };
}
/** φ فاصله، از رگرسیون پنلی تا روز t */
function phiAt(p: P, t: number): number { let a = 0, b = 0; for (let i = 0; i < p.s.length; i++) { const x = p.r[i]; let s = 0, m = 0, prev = 0; for (let k = Math.max(1, t - 244); k <= t; k++) if (ok(x[k])) { m = 0.97 * m + 0.03 * x[k]!; s = 0.95 * s + (x[k]! - m); a += prev * s; b += prev * prev; prev = s; } } return b > 0 ? clip(a / b, 0, 0.98) : 0.9; }
/** ارزش بودن در هر صندوق برای ده روز بعد، با اجازه جابه‌جایی دوباره و پرداخت هزینه هر بار (زنجیره‌ای، نه لزوماً رفت و برگشت) */
function value(f: Fit, w: number, cost: number): { V: number[]; stay: number[] } {
  const N = f.carry.length; let V = new Array(N).fill(0), stay = new Array(N).fill(0);
  for (let k = MAXK; k >= 1; k--) { const u = nextDow(w, k + 1), m = Math.max(...V) - cost, X = f.carry.map((c, i) => (f.n[i] < 30 ? -1 : c + f.eff[i][u] - 0.5 * f.gap[i] * (f.phi ** (k - 1) - f.phi ** k))); stay = stay.map((q, i) => (V[i] >= m ? q + 1 : 1)); V = V.map((v, i) => X[i] + Math.max(v, m)); }
  return { V, stay };
}
export type HopRow = { symbol: string; carry: number; day: string; day_eff: number; score: number };
export type HopMove = { from: string; to: string; days: number; gain: number; cost: number; net: number };
export type HopOut = { asof: string; from: string; funds: number; weeks: number; cost: number; strat: number; base: number; hold: number; ceiling: number; excess: number; p: number; halves: [number, number]; hops: number; status: "confirmed" | "unproven" | "rejected"; spread: number; rows: HopRow[]; best: string; curve: [string, number][]; base_curve: [string, number][] };
const pick = (f: Fit, w: number, i: number, cost: number): HopMove & { j: number } => { const { V, stay } = value(f, w, cost); let j = -1; for (let q = 0; q < V.length; q++) if (q !== i && f.n[q] >= 30 && (j < 0 || V[q] > V[j])) j = q; return { j, from: "", to: "", days: j < 0 ? 0 : stay[j], gain: j < 0 ? 0 : V[j] - V[i], cost, net: j < 0 ? -1 : V[j] - V[i] - cost }; };
export function runHop(h: Record<string, Series>, tier: "high" | "low" = "high", slip = 0.0002): HopOut {
  const p = hopPanel(h), n = p.d.length, N = p.s.length, fee = fundFee("fixed", tier), cost = fee.buy + fee.sell + slip; if (N < 4 || n < 200) throw new Error("برای آزمون چرخش درآمد ثابت حداقل ۴ صندوق با ۲۰۰ روز تاریخچه لازم است");
  let start = 100; while (start < n - 80 && p.r.filter((x) => x.slice(0, start).filter(ok).length >= 60 && ok(x[start])).length < 4) start++;
  let phi = phiAt(p, start), held = -1, hops = 0, kept = -1; const A: number[] = [], B: number[] = [], H: number[] = [], D: string[] = [];
  for (let t = start; t < n - 2; t++) {
    if ((t - start) % 20 === 0) phi = phiAt(p, t); const f = fit(p, t, phi), live = f.n.map((x) => x >= 30); let c = 0;
    if (held < 0 || !live[held]) { const r = f.carry.map((x, i) => (live[i] ? x : -1)); const j = r.indexOf(Math.max(...r)); if (held >= 0 && held !== j) { c = cost; hops++; } held = j; if (kept < 0) kept = j; } else { const m = pick(f, p.w[t], held, cost); if (m.j >= 0 && m.net > 0.15 * cost) { held = m.j; c = cost; hops++; } }
    const x = p.r[held][t + 2], all = p.r.map((q, i) => (live[i] ? q[t + 2] : null)).filter(ok); if (!all.length) continue; const b = mean(all)!; A.push((ok(x) ? x : 0) - c); B.push(b); H.push(p.r[kept][t + 2] ?? b); D.push(p.d[t + 2]);
  }
  const W: number[] = []; for (let i = 0; i + 5 <= A.length; i += 5) { let s = 0; for (let k = i; k < i + 5; k++) s += A[k] - B[k]; W.push(s); }
  // سقف نظری: برنامه‌ریزی پویا با دانستن آینده
  const t0 = start + 2, V = new Float64Array(N); for (let t = n - 1; t >= t0; t--) { let m = -Infinity; const g = p.r.map((r, i) => (r[t] ?? 0) + V[i]); for (const x of g) m = Math.max(m, x); for (let i = 0; i < N; i++) V[i] = Math.max(g[i], m - cost); }
  const y = A.length / DAY, an = (x: number[]) => Math.exp(x.reduce((s, q) => s + q, 0) / y) - 1, q = Math.floor(W.length / 2), halves: [number, number] = [mean(W.slice(0, q))! * 49, mean(W.slice(q))! * 49], pv = W.length > 10 ? bootP(W) : 1, ex = mean(W)! * 49;
  const T = n - 1, F = fit(p, T, phiAt(p, T)), sc = p.s.map((_, i) => { let g = MAXK * F.carry[i] - F.gap[i] * (1 - F.phi ** MAXK) * 0.5; for (let k = 1; k <= MAXK; k++) g += F.eff[i][nextDow(p.w[T], k + 1)]; return g; }), DN = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "", "", "شنبه"], rows = p.s.map((symbol, i) => { const e = F.eff[i], b = [6, 0, 1, 2, 3].reduce((x, w) => (e[w] > e[x] ? w : x), 6); return { symbol, carry: Math.exp(F.carry[i] * DAY) - 1, day: DN[b], day_eff: e[b], score: F.n[i] >= 30 ? sc[i] : -1 }; }).filter((r) => r.score > -1).sort((a, b) => b.score - a.score);
  const day = p.d.map((_, t) => p.r.map((r) => r[t]).filter(ok)).filter((x) => x.length >= 4).slice(-245), spread = mean(day.map((x) => quantile(x, 0.9)! - median(x)!)) ?? 0; let g1 = 0, g2 = 0;
  return { asof: p.d[T], from: D[0], funds: N, weeks: W.length, cost, strat: an(A), base: an(B), hold: an(H), ceiling: Math.exp(Math.max(...V) / y) - 1, excess: ex, p: pv, halves, hops: hops / y, status: pv < 0.05 && Math.min(...halves) > 0 ? "confirmed" : ex < 0 ? "rejected" : "unproven", spread, rows, best: rows[0]?.symbol ?? "", curve: D.map((d, i) => [d, Math.exp((g1 += A[i]))]), base_curve: D.map((d, i) => [d, Math.exp((g2 += B[i]))]) };
}
/** برای صندوق‌هایی که الان داری: بمان یا جابه‌جا شو */
export function hopMoves(h: Record<string, Series>, held: string[], tier: "high" | "low" = "high", slip = 0.0002): HopMove[] {
  const p = hopPanel(h), T = p.d.length - 1, fee = fundFee("fixed", tier), cost = fee.buy + fee.sell + slip; if (T < 120) return []; const F = fit(p, T, phiAt(p, T)); return held.flatMap((s) => { const i = p.s.indexOf(s); if (i < 0) return []; const m = pick(F, p.w[T], i, cost); return m.j < 0 ? [] : [{ from: s, to: p.s[m.j], days: m.days, gain: m.gain, cost: m.cost, net: m.net }]; });
}
