// حد ضرر و هدف از ساختار خود نمودار. هر هدفی که سود به زیانش ۲ یا بیشتر باشد در «پله‌ها» هست؛ هدف اصلی نزدیک‌ترین سطح واقعی با احتمال معقول است.
import { Series, clip } from "./math"; import { MINRR, Step, ladder, mainStep } from "./scan"; import { paths } from "./sim";
export { MINRR }; export type Smart = { stop: number; target: number; t1: number; rr: number; p: number; pStop: number; hold: number; why: string; steps?: Step[] };
export const MAXHOLD = 60;
export function smart(h: Series | undefined, ref: number, sd: number, rf = 0.33): Smart {
  const v = h?.v ?? [], low = v.length > 12 ? Math.min(...v.slice(-10), ref) : ref, raw = (ref - low * (1 - 0.5 * sd)) / ref, d = clip(raw, 2.2 * sd, 4.1 * sd), r0 = Math.round, stop = ref * (1 - d), P = h ? paths(h, MAXHOLD, rf, 500, 9) : null, w = v[v.length - 1] === ref ? v : [...v, ref];
  const steps = P && v.length > 60 ? ladder(w, ref, stop, P, 0.006, rf) : [], good: Step | undefined = steps.length ? mainStep(steps) : undefined, rr = good?.rr ?? MINRR, target = good?.t ?? ref * (1 + rr * d);
  return { stop: r0(stop), target: r0(target), t1: r0(ref * (1 + Math.min(rr / 2, 2) * d)), rr, p: good?.p ?? NaN, pStop: good?.pStop ?? NaN, hold: MAXHOLD, steps, why: `${raw >= 2.2 * sd && raw <= 4.1 * sd ? "حد ضرر زیر کف ده روز اخیر است" : "حد ضرر به اندازه نوسان معمول نماد فاصله دارد"} و هدف ${good ? good.name : "دو برابر ریسک"}.` };
}
