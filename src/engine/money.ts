// مقایسه پول: با یک سرمایه و یک دوره، هر روش آخرش چقدر پول می‌سازد و بدترین افتش چقدر است.
import type { Bars } from "./zones";
export type MTrade = { s: string; d: string; end: string; e: number; stop: number; r: number; open?: boolean };
export type Line = { key: string; fin: number; ret: number; dd: number; n: number; busy: number; stop: number; size: number; skip: number; deals: Deal[]; v: number[] };
export const MV = 7;
/** سرنوشت هر محدوده یک‌ساعته در آزمون، برای بررسی چشمی. w: take گرفته شد، wait قیمت نرسید، pat الگوی ۵ دقیقه کامل نشد، old مهلت تمام شد، broke محدوده شکست، halt صف یا کم‌نوسان، near ورود چسبیده به هدف یا زیر حد ضرر، rr سود به ریسک کم، dup همان ورود در محدوده دیگر یا ورود قبلی به همین محدوده */
export type Why = { s: string; kind: "near" | "origin"; both: boolean; five: boolean; lo: number; hi: number; stop: number; level: number; from: string; brk: string; touch?: string; peak: number; w: "take" | "wait" | "pat" | "old" | "broke" | "halt" | "near" | "rr" | "dup"; at?: string; e?: number; t1?: number; t2?: number; rr?: number };
export type Deal = { s: string; d: string; end: string; e: number; x: number; stop: number; in: number; gain: number; open?: boolean };
export type Money = { ver: number; from: string; to: string; cap: number; rf: number; days: string[]; risks: { risk: number; mine: Line; late: Line; noTop: number }[]; bench: Line[]; held: number; why?: Why[] };
/** بیشترین سهم یک معامله از سرمایه؛ وام و اهرم در کار نیست */
export const PCAP = 1 / 3, SWITCH = 0.00075;
const gap = (a: string, b: string) => Math.max(0, (Date.parse(b) - Date.parse(a)) / 864e5);
export const maxDrop = (v: number[]): number => { let p = v[0] ?? 0, d = 0; for (const x of v) { p = Math.max(p, x); d = Math.min(d, x / p - 1); } return d; };
/** قیمت پایانی هر روز؛ روز بی‌معامله، آخرین قیمت قبلی */
const closes = (b: Bars, days: string[]): (number | null)[] => { let i = -1, last: number | null = null; return days.map((d) => { while (i + 1 < b.d.length && b.d[i + 1] <= d) last = b.c[++i]; return last; }); };
const line = (key: string, C: number, v: number[], n = 0, busy = 1, stop = 0, size = 0, skip = 0, deals: Deal[] = []): Line => ({ skip, deals, stop, size, key, fin: v[v.length - 1], ret: v[v.length - 1] / C - 1, dd: maxDrop(v), n, busy, v });
/** حجم هر معامله طوری است که خوردن حد ضرر، با کارمزد، همان درصد سرمایه را کم کند. پول بیکار هر روز سود درآمد ثابت می‌گیرد. هر نماد فقط یک معامله باز دارد و اگر پول کافی نباشد معامله کوچک‌تر یا رد می‌شود. */
export function account(key: string, T: MTrade[], P: Record<string, (number | null)[]>, cost: Record<string, number>, days: string[], C: number, risk: number, rf: number): Line {
  const L = T.filter((x) => x.d.slice(0, 10) >= days[0]).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)), open: { t: MTrade; in: number; now: number }[] = [], v: number[] = []; let cash = C, k = 0, n = 0, busy = 0, st = 0, sz = 0, skip = 0; const deals: Deal[] = [];
  const flush = (until: (end: string) => boolean) => { for (let i = open.length - 1; i >= 0; i--) if (until(open[i].t.end)) { const o = open.splice(i, 1)[0], g = o.t.r * (1 - o.t.stop / o.t.e); cash += o.in * (1 + g); deals.push({ s: o.t.s, d: o.t.d, end: o.t.end, e: o.t.e, x: o.t.e * (1 + g + cost[o.t.s]), stop: o.t.stop, in: o.in, gain: o.in * g, open: o.t.open }); } };
  days.forEach((d, q) => { if (q) cash *= (1 + rf) ** (gap(days[q - 1], d) / 365);
    for (; k < L.length && L[k].d.slice(0, 10) <= d; k++) { const t = L[k]; flush((e) => e < t.d); if (open.some((o) => o.t.s === t.s)) { skip++; continue; } const eq = cash + open.reduce((a, o) => a + o.now, 0), m = Math.min((risk * eq) / (1 - t.stop / t.e + cost[t.s]), PCAP * eq, cash / (1 + SWITCH)); if (m < 0.01 * eq) { skip++; continue; } cash -= m * (1 + SWITCH); open.push({ t, in: m, now: m }); n++; st += 1 - t.stop / t.e; sz += m / eq; }
    flush((e) => e.slice(0, 10) <= d); for (const o of open) o.now = (o.in * (P[o.t.s][q] ?? o.t.e)) / o.t.e; const inv = open.reduce((a, o) => a + o.now, 0); v.push(cash + inv); busy += inv / (cash + inv); });
  return line(key, C, v, n, busy / Math.max(1, days.length), n ? st / n : 0, n ? sz / n : 0, skip, deals);
}
export function hold(key: string, B: Bars[], cost: number, days: string[], C: number): Line | null { const S = B.map((b) => closes(b, days)).filter((x) => x[0]); if (!S.length) return null; const v = days.map((_, q) => { const g = S.reduce((a, x) => a + x[q]! / x[0]!, 0) / S.length; return C * (1 - cost / 2) * g * (q === days.length - 1 ? 1 - cost / 2 : 1); }); return line(key, C, v, S.length); }
export function money(H: Record<string, { day: Bars; cost: number }>, mine: MTrade[], late: MTrade[], from: string, to: string, gold: Bars[], C: number, rf: number, risks = [0.005, 0.01, 0.02]): Money {
  const all = [...new Set(Object.values(H).flatMap((x) => x.day.d))].filter((d) => d >= from && d <= to).sort(), days = all.slice(12); if (days.length < 30) throw new Error("دوره برای مقایسه پول کوتاه است");
  const P = Object.fromEntries(Object.entries(H).map(([k, x]) => [k, closes(x.day, days)])), cost = Object.fromEntries(Object.entries(H).map(([k, x]) => [k, x.cost])), avg = Object.values(cost).reduce((a, b) => a + b, 0) / Object.values(cost).length;
  const inWin = (T: MTrade[]) => T.filter((x) => x.d.slice(0, 10) >= days[0]), A = inWin(mine), top = new Set([...A].sort((a, b) => b.r * (1 - b.stop / b.e) - a.r * (1 - a.stop / a.e)).slice(0, 3)), B = inWin(late), rest = A.filter((x) => !top.has(x));
  const fixed = line("fixed", C, days.map((d) => C * (1 + rf) ** (gap(days[0], d) / 365)));
  return { ver: MV, from: days[0], to: days[days.length - 1], cap: C, rf, days, held: Object.keys(H).length, risks: risks.map((risk) => ({ risk, mine: account("mine", A, P, cost, days, C, risk, rf), late: account("late", B, P, cost, days, C, risk, rf), noTop: account("x", rest, P, cost, days, C, risk, rf).fin })), bench: [hold("hold", Object.values(H).map((x) => x.day), avg, days, C), hold("gold", gold, 0.0039, days, C), fixed].filter((x): x is Line => !!x) };
}
