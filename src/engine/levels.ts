// حد ضرر و هدف از ساختار خود نمودار، نه نسبت ثابت. کمترین سود به زیان قابل قبول ۳ به ۱ است.
// نسبت بالاتر یعنی برد کمتر: احتمال رسیدن به هدف پیش از حد ضرر با مسیرهای واقعی همان نماد حساب و کنار عدد نوشته می‌شود.
import { Series, clip } from "./math"; import { paths } from "./sim";
export type Smart = { stop: number; target: number; t1: number; rr: number; p: number; pStop: number; hold: number; why: string };
export const MINRR = 3, MAXHOLD = 45;
export function smart(h: Series | undefined, ref: number, sd: number, rf = 0.33): Smart {
  const v = h?.v ?? [], low = v.length > 12 ? Math.min(...v.slice(-10), ref) : ref, raw = (ref - low * (1 - 0.5 * sd)) / ref, d = clip(raw, 2.2 * sd, 4.1 * sd), r0 = Math.round, stop = ref * (1 - d), S: [number, string][] = [];
  if (v.length > 60) { const m60 = Math.max(...v.slice(-60)), m245 = Math.max(...v.slice(-245)), lo = Math.min(...v.slice(-40)), hi = Math.max(...v.slice(-40)); S.push([m60, "سقف سه‌ماهه"], [m245, "سقف یک‌ساله"], [hi + (hi - lo), "ادامه حرکت به اندازه نوسان دو ماه اخیر"]); }
  const P = h ? paths(h, MAXHOLD, rf, 500, 9) : null, hit = (t: number): [number, number] => { if (!P) return [NaN, NaN]; const a = Math.log(t / ref), b = Math.log(stop / ref); let w = 0, l = 0; for (let p = 0; p < P.N; p++) for (let k = 0; k < P.H; k++) { const x = P.X[p * P.H + k]; if (x <= b) { l++; break; } if (x >= a) { w++; break; } } return [w / P.N, l / P.N]; };
  const good = S.map(([t, w]) => ({ t, w, rr: (t / ref - 1) / d })).filter((x) => x.rr >= MINRR && x.rr <= 7).sort((a, b) => a.rr - b.rr).find((x) => !P || hit(x.t)[0] >= 0.12), rr = good?.rr ?? MINRR, target = ref * (1 + rr * d), [p, q] = hit(target);
  return { stop: r0(stop), target: r0(target), t1: r0(ref * (1 + Math.min(rr / 2, 2) * d)), rr, p, pStop: q, hold: MAXHOLD, why: `${raw >= 2.2 * sd && raw <= 4.1 * sd ? "حد ضرر زیر کف ده روز اخیر است" : "حد ضرر به اندازه نوسان معمول نماد فاصله دارد"} و هدف ${good ? good.w : "سه برابر ریسک"}.` };
}
