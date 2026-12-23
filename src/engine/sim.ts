// مسیرهای قیمت از بازده‌های واقعی خود دارایی (نمونه‌برداری بلوکی)، با نوسان پیش‌بینی‌شده و رانش دلخواه.
import { rng } from "./allocate"; import { Num, Series, clip, logRet, mean, ok, std } from "./math";
export type Paths = { N: number; H: number; X: Float64Array; vol: number };
/** نوسان سالانه پیش‌بینی: ترکیب نوسان تازه و یک‌ساله */
export function volOf(h: Series): Num { const r = logRet(h.v.slice(-750)).filter(ok); if (r.length < 60) return null; const m = mean(r)!; let v = std(r.slice(0, 40))! ** 2; for (const x of r) v = 0.95 * v + 0.05 * (x - m) ** 2; return Math.sqrt(0.6 * v + 0.4 * std(r.slice(-250))! ** 2) * Math.sqrt(245); }
/** X[p*H+t] = بازده لگاریتمی تجمعی تا روز t+1؛ mu: رانش سالانه ساده */
export function paths(h: Series, H: number, mu: number, N = 600, seed = 5): Paths | null {
  const r = logRet(h.v.slice(-750)).filter(ok), v = volOf(h); if (r.length < 100 || !v) return null; const m = mean(r)!, sd = std(r)!; if (!(sd > 0.0015)) return null; const k = v / Math.sqrt(245) / sd, u = rng(seed), X = new Float64Array(N * H), d = Math.log(1 + mu) / 245, E = new Float64Array(H);
  for (let p = 0; p < N; p++) { let s = 0, j = 0; for (let t = 0; t < H; t++) { j = t % 8 === 0 ? Math.floor(u() * r.length) : (j + 1) % r.length; s += (r[j] - m) * k; X[p * H + t] = s; E[t] += Math.exp(s) / N; } }
  for (let p = 0; p < N; p++) for (let t = 0; t < H; t++) X[p * H + t] += d * (t + 1) - Math.log(E[t]); return { N, H, X, vol: v };
}
/** روند چندافقی −۱ تا ۱ نسبت به درآمد ثابت */
export function trendOf(h: Series, rf: number): number { const v = h.v, n = v.length, s = std(logRet(v.slice(-61)).filter(ok)) || 0.02, L = [10, 21, 63, 126].filter((l) => n > l); return L.length ? mean(L.map((l) => clip((Math.log(v[n - 1] / v[n - 1 - l]) - (Math.log(1 + rf) * l) / 245) / (s * Math.sqrt(l)), -2, 2) / 2))! : 0; }
