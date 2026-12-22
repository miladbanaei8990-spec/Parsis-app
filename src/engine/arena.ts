// داوری لیگ: ابزارهای مشترک برای انتخاب بین مدل‌های زیاد، بدون فریب خوردن از شانس.
import { mean, std } from "./math";
import { rng } from "./allocate";
export type League = { fam: string[]; D: number[][] };                     // D[مدل][هفته] = مازاد خالص نسبت به مبنای خودش

/** SPA هنسن: احتمال اینکه بهترینِ این همه مدل، فقط به خاطر زیاد بودن مدل‌ها این‌قدر خوب دیده شود */
export function spa(D: number[][], B = 400, block = 6, seed = 3): { p: number; best: number } {
  const n = D[0]?.length ?? 0; if (n < 30) return { p: 1, best: -1 };
  const M = D.map((d) => mean(d)!), S = D.map((d) => (std(d) || 1e-9) / Math.sqrt(n)), T = M.map((m, i) => m / S[i]), best = T.indexOf(Math.max(...T)), t0 = Math.max(0, T[best]), A = Math.sqrt(2 * Math.log(Math.log(n))), C = D.map((_, i) => (T[i] < -A ? 0 : M[i])), u = rng(seed); let k = 0;
  const idx = new Int32Array(n); for (let b = 0; b < B; b++) { let i = 0; for (let j = 0; j < n; j++) { i = j === 0 || u() < 1 / block ? Math.floor(u() * n) : (i + 1) % n; idx[j] = i; } let mx = 0; for (let m = 0; m < D.length; m++) { let s = 0; const d = D[m]; for (let j = 0; j < n; j++) s += d[idx[j]]; const t = (s / n - C[m]) / S[m]; if (t > mx) mx = t; } if (mx >= t0) k++; }
  return { p: (k + 1) / (B + 1), best };
}
/** PBO (بیلی و لوپز د پرادو): در چند درصد نصف‌کردن‌ها، برنده نیمه اول در نیمه دیگر زیر میانه می‌افتد */
export function pbo(D: number[][], S = 10): number {
  const n = Math.floor((D[0]?.length ?? 0) / S); if (n < 5 || D.length < 4) return 1; const sum = D.map((d) => Array.from({ length: S }, (_, b) => { let s = 0, q = 0; for (let i = b * n; i < (b + 1) * n; i++) { s += d[i]; q += d[i] * d[i]; } return [s, q]; }));
  let bad = 0, all = 0; for (let mask = 0; mask < 1 << S; mask++) { let c = 0; for (let b = 0; b < S; b++) c += (mask >> b) & 1; if (c !== S / 2) continue; const ir = (inn: boolean) => sum.map((x) => { let s = 0, q = 0; for (let b = 0; b < S; b++) if (!!((mask >> b) & 1) === inn) { s += x[b][0]; q += x[b][1]; } const N = (n * S) / 2, m = s / N; return m / Math.sqrt(Math.max(q / N - m * m, 1e-12)); }); const a = ir(true), o = ir(false), w = a.indexOf(Math.max(...a)), rk = o.filter((x) => x < o[w]).length / (o.length - 1); all++; if (rk < 0.5) bad++; }
  return bad / all;
}
/** وزن اولیه: خانواده‌ها برابر، تا خانواده‌ای با ۱۵ نسخه مشابه رأی را نبرد */
export function prior(fam: string[]): number[] { const c = new Map<string, number>(); for (const f of fam) c.set(f, (c.get(f) ?? 0) + 1); return fam.map((f) => 1 / c.size / c.get(f)!); }
export const METHODS = ["hedge", "top", "best", "avg"] as const; export type Method = (typeof METHODS)[number];
/** وزن مدل‌ها در هر هفته. هفته s فقط نتیجه هفته‌های تا s−2 را می‌بیند (هفته s−1 هنوز تمام نشده است) */
export function judge(L: League, how: Method, look = 52): number[][] {
  const N = L.D.length, W = L.D[0]?.length ?? 0, p0 = prior(L.fam), out: number[][] = [], eta = Math.sqrt((2 * Math.log(Math.max(N, 2))) / 104), share = 0.01; let w = [...p0]; const vs = new Array(N).fill(0), vn = new Array(N).fill(0);
  for (let s = 0; s < W; s++) {
    const e = s - 2;
    if (how === "avg") { out.push(p0); continue; }
    if (how === "hedge") {
      if (e >= 0) { for (let i = 0; i < N; i++) { vs[i] += L.D[i][e] ** 2; vn[i]++; } if (e >= 12) { let z = 0; w = w.map((x, i) => { const g = Math.max(-3, Math.min(3, L.D[i][e] / (Math.sqrt(vs[i] / vn[i]) || 1))); const y = x * Math.exp(eta * g); z += y; return y; }); w = w.map((x, i) => (1 - share) * (x / z) + share * p0[i]); } }
      out.push(w); continue;
    }
    if (e < 26) { out.push(p0); continue; }
    const a = Math.max(0, e - look + 1), ir = L.D.map((d) => { const x = d.slice(a, e + 1); return mean(x)! / (std(x) || 1e9); }), ord = ir.map((x, i) => [x, i]).sort((x, y) => y[0] - x[0]), k = how === "best" ? 1 : Math.max(5, Math.round(N / 10)), z = new Array(N).fill(0); for (let j = 0; j < k; j++) z[ord[j][1]] = 1 / k; out.push(z);
  }
  return out;
}
