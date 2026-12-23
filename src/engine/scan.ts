// شکارچی موقعیت: همه نمادها، چند نوع ستاپ، هر هدفی که سود به زیانش ۲ یا بیشتر باشد. انتخاب با خود معامله‌گر است.
// هر ستاپ در روز t فقط داده تا همان روز را می‌بیند؛ همین تابع در آزمون تاریخی هم اجرا می‌شود.
import { Series, clip, logRet, mean, ok, std } from "./math"; import { Paths, paths } from "./sim";
export type SetupKey = "break" | "pull" | "squeeze" | "turn" | "retest" | "leader";
export const SETUP: Record<SetupKey, { name: string; how: string; look: string }> = {
  break: { name: "شکست سقف", how: "قیمت از سقف دو ماهه رد شده یا به آن چسبیده", look: "روی چارت ببین شکست با کندل پرقدرت و حجم بالا بوده و سقف قبلی حالا حمایت شده." },
  pull: { name: "اصلاح در روند", how: "روند بالاست و قیمت تا نزدیک میانگین عقب آمده", look: "روی چارت ببین اصلاح کم‌حجم بوده و کف قبلی نشکسته." },
  squeeze: { name: "فشردگی", how: "دامنه حرکت خیلی جمع شده؛ معمولاً حرکت بزرگ بعدش می‌آید، ولی جهتش قطعی نیست", look: "منتظر خروج از دامنه با حجم باش؛ قبل از آن عجله نکن." },
  turn: { name: "برگشت از کف", how: "بعد از افت بزرگ، از کف جدا شده", look: "دنبال کف دوم بالاتر، واگرایی و ورود پول حقیقی باش." },
  retest: { name: "پولبک به شکست", how: "سقف قبلی شکسته شده و قیمت برای تست آن برگشته", look: "سطح شکسته‌شده باید نگه دارد؛ اگر زیرش بسته شد، موقعیت باطل است." },
  leader: { name: "پیشرو بازار", how: "از بیشتر بازار قوی‌تر و نزدیک سقف یک‌ساله است", look: "شیب را ببین؛ اگر خیلی از میانگین ۲۰ روزه دور است، پله‌ای وارد شو." },
};
export type Step = { t: number; rr: number; name: string; p: number; pStop: number; ev: number };
export type Opp = { symbol: string; setup: SetupKey; also: SetupKey[]; ref: number; stop: number; risk: number; stopWhy: string; steps: Step[]; best: Step; max: Step; score: number; trend: number };
export const MINRR = 2, HOLD = 60;
const hiOf = (v: number[], a: number, b: number) => { let m = -Infinity; for (let i = Math.max(0, a); i < b; i++) if (v[i] > m) m = v[i]; return m; }, loOf = (v: number[], a: number, b: number) => { let m = Infinity; for (let i = Math.max(0, a); i < b; i++) if (v[i] < m) m = v[i]; return m; };
/** نوسان روزانه با داده تا روز i */
const sdAt = (v: number[], i: number) => { const r = logRet(v.slice(Math.max(0, i - 60), i + 1)).filter(ok); return r.length < 20 ? null : clip(Math.max(std(r.slice(-20)) ?? 0, std(r) ?? 0), 0.004, 0.06); };
export type Raw = { setup: SetupKey; stop: number; why: string };
/** ستاپ‌های فعال در روز i */
export function detect(v: number[], i: number): Raw[] {
  if (i < 80) return []; const p = v[i], sd = sdAt(v, i); if (!sd || !(p > 0)) return []; let same = 0; for (let k = i - 19; k <= i; k++) if (v[k] === v[k - 1]) same++; if (same > 7) return [];
  const avg = (n: number) => { let s = 0; for (let k = i - n + 1; k <= i; k++) s += v[k]; return s / n; }, m20 = avg(20), m50 = avg(50), old = i >= 70 ? (() => { let s = 0; for (let k = i - 69; k <= i - 20; k++) s += v[k]; return s / 50; })() : m50, out: Raw[] = [], buf = 0.6 * sd, h40 = hiOf(v, i - 42, i - 1), h40b = hiOf(v, i - 60, i - 12), lo10 = loOf(v, i - 9, i + 1), lo5 = loOf(v, i - 4, i + 1), lo20 = loOf(v, i - 19, i + 1), hi20 = hiOf(v, i - 19, i + 1), hi245 = hiOf(v, i - 245, i + 1), lo120 = loOf(v, i - 119, i + 1), hi120 = hiOf(v, i - 119, i + 1), r60 = p / v[i - 60] - 1;
  const add = (setup: SetupKey, lvl: number, why: string) => { const d = clip(1 - (lvl * (1 - buf)) / p, 2 * sd, 5 * sd); out.push({ setup, stop: p * (1 - d), why }); };
  if (p >= h40 * 0.99 && p <= h40 * (1 + 3 * sd) && m20 > m50) add("break", Math.max(lo10, h40 * (1 - 1.5 * sd)), "زیر سطح شکسته‌شده و کف ده روزه");
  if (m50 > old && p > m50 && p <= m20 * (1 + 0.4 * sd) && p < hi20 * (1 - 1.5 * sd) && p >= lo5) add("pull", lo10, "زیر کف اصلاح اخیر");
  if (hi20 / lo20 - 1 < Math.max(0.045, 3.2 * sd) && (std(logRet(v.slice(i - 10, i + 1)).filter(ok)) ?? 1) < 0.75 * sd) add("squeeze", loOf(v, i - 14, i + 1), "زیر کف دامنه فشرده");
  if (p < hi120 * 0.8 && p > lo20 * (1 + 0.8 * sd) && lo20 <= lo120 * 1.03 && p > v[i - 3]) add("turn", lo20, "زیر کف برگشت");
  if (hiOf(v, i - 11, i + 1) > h40b * 1.02 && p >= h40b * (1 - 0.8 * sd) && p <= h40b * (1 + 1.2 * sd) && p < hiOf(v, i - 11, i + 1) * 0.985) add("retest", Math.min(lo5, h40b * (1 - 1.2 * sd)), "زیر سطحی که قبلاً سقف بود");
  if (p >= hi245 * 0.95 && r60 > 0.12 && m20 > m50) add("leader", Math.max(lo10, m20 * (1 - sd)), "زیر میانگین ۲۰ روزه و کف ده روزه"); return out;
}
/** هدف‌های واقعی چارت: سقف‌های قبلی و حرکت‌های اندازه‌گیری‌شده */
export function targets(v: number[], i: number, risk: number): { t: number; name: string }[] {
  const p = v[i], out: { t: number; name: string }[] = [], w = 6; const push = (t: number, name: string) => { if (t > p * 1.01 && !out.some((x) => Math.abs(x.t / t - 1) < 0.012)) out.push({ t, name }); };
  for (let k = i - w; k > Math.max(w, i - 500); k--) { const x = v[k]; if (x <= p * 1.02) continue; let top = true; for (let q = k - w; q <= k + w; q++) if (v[q] > x) { top = false; break; } if (top) push(x, k > i - 65 ? "سقف سه‌ماهه" : k > i - 250 ? "سقف یک‌ساله" : "سقف قدیمی"); }
  const lo = loOf(v, i - 40, i + 1), hi = hiOf(v, i - 40, i + 1), lo2 = loOf(v, i - 120, i + 1), hi2 = hiOf(v, i - 120, i + 1); push(hi + (hi - lo), "ادامه به اندازه موج دو ماهه"); push(hi2 + 0.618 * (hi2 - lo2), "امتداد ۱٫۶۱۸ موج شش‌ماهه"); push(hi2 + (hi2 - lo2), "ادامه به اندازه موج شش‌ماهه");
  for (const k of [2, 3, 5]) if (!out.some((x) => x.t / p - 1 >= k * risk * 0.9 && x.t / p - 1 <= k * risk * 1.3)) push(p * (1 + k * risk), `${k.toLocaleString("fa-IR")} برابر ریسک`); return out.sort((a, b) => a.t - b.t);
}
/** هدف اصلی: نزدیک‌ترین سطح واقعی چارت که احتمال معقول دارد؛ پله‌های دورتر «پتانسیل»اند، نه هدف اصلی */
export const mainStep = (S: Step[]): Step => S.find((x) => x.p >= 0.2 && !x.name.endsWith("برابر ریسک")) ?? S.find((x) => x.p >= 0.2) ?? S[0];
/** پله‌های هدف با احتمال رسیدن پیش از حد ضرر. ev: میانگین معامله بر حسب «چند برابر ریسک»، پس از کارمزد و منهای سود درآمد ثابت در همان روزها، بدون فرض روند */
export function ladder(v: number[], ref: number, stop: number, P: Paths, cost: number, rf = 0.3): Step[] {
  const risk = 1 - stop / ref, ls = Math.log(stop / ref), day = Math.log(1 + rf) / 245; return targets(v, v.length - 1, risk).map((x): Step => { const lt = Math.log(x.t / ref); let w = 0, l = 0, s = 0; for (let q = 0; q < P.N; q++) { let e = NaN, k = 0; for (; k < P.H; k++) { const y = P.X[q * P.H + k]; if (y <= ls) { l++; e = -risk; break; } if (y >= lt) { w++; e = x.t / ref - 1; break; } } s += (Number.isNaN(e) ? Math.exp(P.X[q * P.H + P.H - 1]) - 1 : e) - cost - day * Math.min(P.H, k + 1); } return { t: Math.round(x.t), rr: (x.t / ref - 1) / risk, name: x.name, p: w / P.N, pStop: l / P.N, ev: s / P.N / risk }; }).filter((x) => x.rr >= MINRR - 0.02 && x.rr <= 25 && x.p >= 0.01);
}
/** ref: قیمت الان. rf فقط رانش خنثی مسیرهاست؛ روند ادامه‌دار فرض نشده */
export function opps(symbol: string, h: Series, ref: number, cost: number, rf: number, trend: number): Opp | null {
  const same = Math.abs(h.v[h.v.length - 1] / ref - 1) < 1e-9, v = same ? h.v : [...h.v, ref], i = v.length - 1, D = detect(v, i); if (!D.length) return null; const P = paths({ d: h.d, v: h.v }, HOLD, rf, 500, 9); if (!P) return null;
  const order: SetupKey[] = ["retest", "break", "pull", "squeeze", "leader", "turn"], a = D.sort((x, y) => order.indexOf(x.setup) - order.indexOf(y.setup))[0], risk = 1 - a.stop / ref;
  const steps = ladder(v, ref, a.stop, P, cost, rf); if (!steps.length) return null;
  // سقف پتانسیل: دورترین هدفی که دست‌کم ۳٪ مسیرها به آن می‌رسند
  const best = mainStep(steps), far = steps.filter((x) => x.p >= 0.03), max = far[far.length - 1] ?? steps[0]; return { symbol, setup: a.setup, also: D.slice(1).map((x) => x.setup), ref, stop: Math.round(a.stop), risk, stopWhy: a.why, steps, best, max, trend, score: trend + 0.25 * Math.min(3, D.length) + 0.3 * Math.log2(max.rr) + 2 * (best.p - 1 / (1 + best.rr)) };
}
// ---------- آزمون تاریخی ----------
export type SetRow = { setup: SetupKey; n: number; weeks: number; cells: { rr: number; hit: number; base: number; need: number; r: number; edge: number; t: number | null }[] };
export type ScanTest = { rows: SetRow[]; base: { rr: number; hit: number; r: number }[]; from: string; to: string; stocks: number };
export const RRS = [2, 3, 5, 10];
/** ورود روز بعد. مقایسه با خرید همه سهم‌ها در همان روز و با همان اندازه حد ضرر (چند برابر نوسان خود سهم).
 *  روزی که سهم نزدیک سقف مجاز بسته (صف خرید) یا بیشتر روزهایش بی‌تغییر بوده، برای هیچ‌کدام خرید حساب نمی‌شود؛ وگرنه «بازار» سودی می‌گیرد که کسی نمی‌توانست بگیرد.
 *  اگر حد ضرر پایه فرق کند، در بازار صعودی حد ضرر تنگ‌تر خودش «چند برابر ریسک» را بزرگ‌تر نشان می‌دهد و هر الگویی به ناحق بازنده می‌شود. */
export function scanTest(H: Record<string, Series>, cost: number): ScanTest {
  type Out = { r: number[]; h: boolean[] }; type T = { d: string; s: SetupKey; b: number } & Out; const L = Object.values(H).filter((h) => h.v.length >= 160), at = new Map<string, { v: number[]; i: number; sd: number }[]>(), all: T[] = []; let from = "9", to = "";
  const LOCK = 0.028, buyable = (v: number[], i: number) => { if (v[i + 1] / v[i] - 1 >= LOCK) return false; let same = 0; for (let k = i - 19; k <= i; k++) if (v[k] === v[k - 1]) same++; return same <= 7; }, run = (v: number[], i: number, d: number): Out | null => { const e = v[i + 1], r = RRS.map(() => NaN), h = RRS.map(() => false), end = Math.min(v.length - 1, i + 1 + HOLD); for (let k = i + 2; k <= end; k++) { const x = v[k] / e - 1; if (x <= -d) { RRS.forEach((_, q) => { if (Number.isNaN(r[q])) r[q] = (x - cost) / d; }); break; } RRS.forEach((R, q) => { if (Number.isNaN(r[q]) && x >= R * d) { r[q] = (x - cost) / d; h[q] = true; } }); } if (r.some(Number.isNaN)) { if (end < i + 1 + HOLD) return null; const x = v[end] / e - 1; RRS.forEach((_, q) => { if (Number.isNaN(r[q])) r[q] = (x - cost) / d; }); } return { r, h }; };
  const bin = (k: number) => Math.round(k * 4) / 4; for (const h of L) { const v = h.v; for (let i = 100; i + 2 < v.length; i++) { const d = h.d[i]; if (new Date(d).getUTCDay() !== 1) continue; const sd = sdAt(v, i); if (!sd || !buyable(v, i)) continue; (at.get(d) ?? at.set(d, []).get(d)!).push({ v, i, sd }); if (d < from) from = d; if (d > to) to = d; for (const x of detect(v, i)) { const b = bin((1 - x.stop / v[i]) / sd), y = run(v, i, b * sd); if (y) all.push({ d, s: x.setup, b, ...y }); } } }
  const memo = new Map<string, { r: number[]; h: number[] } | null>(), base = (d: string, b: number) => { const k = `${d}|${b}`, c = memo.get(k); if (c !== undefined) return c; const O = at.get(d)!.map((x) => run(x.v, x.i, b * x.sd)).filter((x): x is Out => !!x), o = O.length ? { r: RRS.map((_, q) => mean(O.map((x) => x.r[q]))!), h: RRS.map((_, q) => O.filter((x) => x.h[q]).length / O.length) } : null; memo.set(k, o); return o; };
  const rows = (Object.keys(SETUP) as SetupKey[]).map((s): SetRow => { const A = all.filter((x) => x.s === s), W = new Map<string, number[][]>(); for (const x of A) { const m = base(x.d, x.b)!; (W.get(x.d) ?? W.set(x.d, []).get(x.d)!).push(x.r.map((y, q) => y - m.r[q])); } return { setup: s, n: A.length, weeks: W.size, cells: RRS.map((rr, q) => { const ex = [...W.values()].map((a) => mean(a.map((y) => y[q]))!), k = ex.length * (5 / Math.max(5, HOLD / 3)), sd = std(ex); return { rr, hit: A.length ? A.filter((x) => x.h[q]).length / A.length : 0, base: mean(A.map((x) => base(x.d, x.b)!.h[q])) ?? 0, need: 1 / (1 + rr), r: mean(A.map((x) => x.r[q])) ?? 0, edge: mean(ex) ?? 0, t: k >= 5 && sd ? mean(ex)! / (sd / Math.sqrt(k)) : null }; }) }; });
  const B = [...at.keys()].map((d) => base(d, 2.5)).filter((x): x is { r: number[]; h: number[] } => !!x); return { rows, base: RRS.map((rr, q) => ({ rr, hit: mean(B.map((x) => x.h[q])) ?? 0, r: mean(B.map((x) => x.r[q])) ?? 0 })), from, to, stocks: L.length };
}
