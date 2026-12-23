// افق تصمیم و بازده دوره‌ای.
import { mean, quantile } from "./math";
export type HKey = "d" | "w" | "m" | "q" | "y";
/** step: فاصله دو تصمیم (روز معاملاتی). hold: چند تصمیم آخر هم‌زمان در سبد می‌مانند؛
 *  در افق بلند هر هفته فقط بخشی از سبد عوض می‌شود ⇒ نگهداری طولانی، بی آنکه نتیجه به یک روز شروع خاص وابسته شود */
export const HORIZON: Record<HKey, { name: string; step: number; hold: number; days: number }> = { d: { name: "زیر یک هفته", step: 2, hold: 1, days: 2 }, w: { name: "هفتگی", step: 5, hold: 1, days: 5 }, m: { name: "ماهانه", step: 5, hold: 4, days: 21 }, q: { name: "سه‌ماهه", step: 5, hold: 13, days: 63 }, y: { name: "سالانه", step: 5, hold: 49, days: 245 } };
export const HKEYS = Object.keys(HORIZON) as HKey[];
export const SPANS: [number, string][] = [[3, "۳ روز"], [5, "یک هفته"], [21, "یک ماه"], [63, "سه ماه"], [126, "شش ماه"], [245, "یک سال"]];
export type Period = { days: number; name: string; from: string; to: string; s: number; b: number; roll: { mean: number; base: number; pos: number; win: number; worst: number; n: number } | null };
/** برای هر طول دوره: نتیجه آخرین دوره (با تاریخ) و خلاصه همه دوره‌های هم‌طول در گذشته. n = تعداد دوره‌های بدون هم‌پوشانی */
export function periods(c: [string, number][], b: [string, number][]): Period[] {
  const L = Math.min(c.length, b.length) - 1; return SPANS.filter(([k]) => L >= k).map(([k, name]) => { const S: number[] = [], B: number[] = []; for (let i = k; i <= L; i++) { S.push(c[i][1] / c[i - k][1] - 1); B.push(b[i][1] / b[i - k][1] - 1); } const e = S.length - 1, n = Math.floor(L / k); return { days: k, name, from: c[L - k][0], to: c[L][0], s: S[e], b: B[e], roll: n >= 3 ? { mean: mean(S)!, base: mean(B)!, pos: S.filter((x) => x > 0).length / S.length, win: S.filter((x, i) => x > B[i]).length / S.length, worst: quantile(S, 0.05)!, n } : null }; });
}
/** میانگین چند تصمیم آخر */
export const smooth = (w: [number, number][], hold: number): [number, number][] => (hold <= 1 ? w : w.map((_, s) => { const a = Math.max(0, s - hold + 1); let x = 0, y = 0; for (let j = a; j <= s; j++) { x += w[j][0]; y += w[j][1]; } return [x / (s - a + 1), y / (s - a + 1)]; }));
