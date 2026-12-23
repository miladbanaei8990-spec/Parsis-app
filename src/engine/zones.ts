// استراتژی شخصی: برگشت قیمت به اصلاحی که پیش از شکست سقف (یا کف) ساخته شده.
// دو محدوده: «پیش از شکست» = آخرین اصلاح قبل از شکست، «اوریجین» = اولین اصلاح ابتدای همان حرکت.
// حد ضرر زیر کل محدوده، هدف اول سقف موجِ شکست (قله‌ای که قیمت از آن برگشته)، هدف‌های بعدی سقف‌های قدیمی بالاتر. در هدف اول چیزی فروخته نمی‌شود؛ حد ضرر سربه‌سر می‌شود.
// همه‌چیز علّی است: در کندل t فقط داده تا همان کندل دیده می‌شود. برای کف‌های شکسته، همین کد روی قیمت وارونه (۱ تقسیم بر قیمت) اجرا می‌شود.
import { Num, mean, std } from "./math"; import { toJ } from "./calendar"; import { MTrade, Money, money } from "./money";
export type Bars = { d: string[]; o: number[]; h: number[]; l: number[]; c: number[] };
export type ZKind = "near" | "origin"; export type Zone = { kind: ZKind; lo: number; hi: number; from: number; to: number; brk: number; level: number; stop: number; targets: number[]; both: boolean; base: boolean; moved: boolean; leg: number };
export type Scale = { major: number; minor: number }; export const DAILY: Scale = { major: 3, minor: 1.2 }, HOURLY: Scale = { major: 2.5, minor: 1.2 }, FIVE: Scale = { major: 3, minor: 1.2 };
export const ZLIFE = 120, BUF = 0.35;
export const flip = (b: Bars): Bars => ({ d: b.d, o: b.o.map((x) => 1 / x), h: b.l.map((x) => 1 / x), l: b.h.map((x) => 1 / x), c: b.c.map((x) => 1 / x) });
export const cut = (b: Bars, a: number, z = b.d.length): Bars => ({ d: b.d.slice(a, z), o: b.o.slice(a, z), h: b.h.slice(a, z), l: b.l.slice(a, z), c: b.c.slice(a, z) });
/** دامنه معمول هر کندل به نسبت قیمت، میانگین ۲۰ کندل */
export function atr(b: Bars): number[] { const n = b.c.length, out = new Array<number>(n).fill(0); let s = 0; const q: number[] = []; for (let i = 0; i < n; i++) { const p = i ? b.c[i - 1] : b.o[i], tr = (Math.max(b.h[i], p) - Math.min(b.l[i], p)) / p; q.push(tr); s += tr; if (q.length > 20) s -= q.shift()!; out[i] = Math.max(1e-4, s / q.length); } return out; }
type Piv = { i: number; p: number; up: boolean; at: number };
/** کندل نزولی اول سقفش را زده بعد کفش را؛ صعودی برعکس */
const bear = (b: Bars, i: number) => b.c[i] < b.o[i];
/** پیوت‌ها: چرخش وقتی قطعی است که قیمت k برابر دامنه معمول از آن دور شده باشد؛ at = کندلی که قطعی شد. یک کندل بلند می‌تواند هم سقف و هم کف باشد */
function pivots(b: Bars, A: number[], k: number): Piv[] {
  const out: Piv[] = []; let dir = 0, hi = 0, lo = 0; const step = (i: number, up: boolean) => { const w = k * A[i];
    if (up) { if (dir <= 0 && b.h[i] > b.l[lo] * (1 + w)) { out.push({ i: lo, p: b.l[lo], up: false, at: i }); dir = 1; hi = i; } else if (dir >= 0 && b.h[i] > b.h[hi]) hi = i; }
    else if (dir >= 0 && b.l[i] < b.h[hi] * (1 - w)) { out.push({ i: hi, p: b.h[hi], up: true, at: i }); dir = -1; lo = i; } else if (dir <= 0 && b.l[i] < b.l[lo]) lo = i; };
  for (let i = 1; i < b.c.length; i++) { const d = bear(b, i); step(i, d); step(i, !d); } return out;
}
/** سقف‌های معتبر: چرخش کوچکی که بعدش قیمت دست‌کم major برابر دامنه معمول افت کرده، پیش از آنکه خودش رد شود */
function tops(b: Bars, A: number[], m: Piv[], major: number): Piv[] { const out: Piv[] = []; for (const x of m) if (x.up) for (let i = bear(b, x.i) ? x.i : x.i + 1; i < b.c.length; i++) { if (i > x.at && b.h[i] > x.p) break; if (b.l[i] < x.p * (1 - major * A[i])) { out.push({ ...x, at: Math.max(i, x.at) }); break; } } return out.sort((a, c) => a.at - c.at); }
/** مصرف و انتقال: اگر پیش از شکست، اصلاح بعدی تا نصف محدوده‌ای پایین بیاید، سفارش‌های آن محدوده به همان اصلاحِ مصرف‌کننده منتقل می‌شود.
 *  محدوده تازه از بالاترین قیمت بعد از کف قبلی تا کف اصلاح مصرف‌کننده است. خروجی: محدوده‌های دست‌نخورده به ترتیب زمان */
function transfer(b: Bars, C: [number, number][]): [number, number, boolean][] { const out: [number, number, boolean][] = []; for (const [f0, z] of C) { let f = f0, moved = false; while (out.length) { const [pf, pz] = out[out.length - 1]; if (b.l[z] > (b.h[pf] + b.l[pz]) / 2) break; for (let i = pz; i < f; i++) if (b.h[i] > b.h[f]) f = i; out.pop(); moved = true; } out.push([f, z, moved]); } return out; }
/** سقف تجمع کنار کف: بالاترین بدنه کندل‌ها از کف تا وقتی قیمت با فاصله از آن جدا شود. باز شدنِ بالای کندل ریزش و سایه‌ها حساب نیست */
const baseTop = (b: Bars, L: number, t: number, atrL: number): number => { let top = bear(b, L) ? b.c[L] : Math.max(b.c[L], b.o[L]); for (let i = L + 1; i < t; i++) { if (b.l[i] > top * (1 + 0.5 * atrL)) break; top = Math.max(top, b.c[i], b.o[i]); } return top; };
/** همه محدوده‌های صعودی. brk: کندل شکست (رد شدن سایه کافی است)؛ محدوده از کندل بعد از آن قابل معامله است.
 *  اگر بین کف و شکست اصلاحی نباشد، خود کف محدوده است و هر دو نقش را دارد؛ سقفش از دوسوم راه کف تا سقف شکسته بالاتر نمی‌رود. */
export function zones(b: Bars, sc: Scale = DAILY, move = true): Zone[] {
  const A = atr(b), m = pivots(b, A, sc.minor), M = tops(b, A, m, sc.major), out: Zone[] = []; let k = 0, open: Piv[] = []; const old: Piv[] = [];
  for (let t = 1; t < b.c.length; t++) { while (k < M.length && M[k].at < t) { open.push(M[k]); old.push(M[k]); k++; }
    const hit = open.filter((x) => b.h[t] > x.p); if (!hit.length) continue; open = open.filter((x) => b.h[t] <= x.p); const H = hit.reduce((a, x) => (x.i > a.i ? x : a)); // آخرین سقف مهمی که شکست
    let L = bear(b, H.i) ? H.i : H.i + 1; for (let q = L + 1; q <= t; q++) if (b.l[q] < b.l[L]) L = q; if (L >= t) continue; const C: [number, number][] = []; for (let q = 1; q < m.length; q++) { const h = m[q - 1], l = m[q]; if (h.up && !l.up && h.i > L && l.at <= t && l.p > b.l[L]) C.push([h.i, l.i]); }
    const make = (kind: ZKind, f: number, z: number, both: boolean, hi = b.h[f], moved = false) => { const lo = b.l[z], stop = lo * (1 - BUF * A[t]); if (!(hi > lo) || hi >= H.p * 0.997) return; out.push({ kind, lo, hi, from: f, to: z, brk: t, level: H.p, stop, both, base: f === z, moved, leg: b.l[L], targets: [H.p, ...old.filter((x) => x.p > H.p * 1.01).map((x) => x.p)].sort((x, y) => x - y) }); };
    if (C.length) { const live = move ? transfer(b, C) : C.map((x): [number, number, boolean] => [x[0], x[1], false]), near = live[live.length - 1], first = live[0]; make("near", near[0], near[1], first === near, undefined, near[2]); if (first !== near) make("origin", first[0], first[1], false, undefined, first[2]); } else { const lo = b.l[L]; make("near", L, L, true, Math.min(Math.max(baseTop(b, L, t, A[t]), lo * (1 + 0.6 * A[t])), lo + (2 / 3) * (H.p - lo))); } }
  return out;
}
/** هدف اول: سقف موجی که بعد از شکست ساخته شد و قیمت از آن به محدوده برگشت (peak)، نه سقف قدیمی شکسته‌شده.
 *  هدف بعدی: نزدیک‌ترین سقف قدیمی بالاتر از آن؛ اگر نبود، نیم موج بالاتر (open) */
export function goals(z: Zone, entry: number, peak: number): { t1: number; t2: number; all: number[]; rr1: number; rr2: number; open: boolean } { const r = entry - z.stop, t1 = peak, up = [...new Set(z.targets)].filter((x) => x > t1 * 1.01).sort((a, b) => a - b).filter((x, i, a) => !i || x > a[i - 1] * 1.01), t2 = up[0] ?? t1 + 0.5 * (t1 - z.lo); return { t1, t2, all: [t1, ...up], rr1: (t1 - entry) / r, rr2: (t2 - entry) / r, open: !up.length }; }
export type ZState = "wait" | "in"; export type Live = { z: Zone; state: ZState; dist: number; entry: number; peak: number; touched: number | null; risk: number; t1: number; t2: number; all: number[]; rr1: number; rr2: number; open: boolean };
/** محدوده‌هایی که هنوز زنده‌اند: نشکسته‌اند، بار اول است و بعد از برخورد هنوز نیمه راه تا هدف اول را نرفته‌اند (بعد از آن، برگشت دوم حساب می‌شود) */
export function live(b: Bars, ref: number, sc: Scale = DAILY, far = 0.1): Live[] {
  const n = b.c.length, out: Live[] = []; for (const z of zones(b, sc)) { if (n - 1 - z.brk > ZLIFE) continue; let peak = b.h[z.brk], touched: number | null = null, dead = false; for (let i = z.brk + 1; i < n && !dead; i++) { if (b.c[i] < z.stop) dead = true; if (touched === null) { if (b.l[i] <= z.hi) touched = i; else peak = Math.max(peak, b.h[i]); } else if (b.h[i] >= z.hi + 0.5 * (peak - z.hi)) dead = true; } if (dead || ref <= z.stop) continue;
    const dist = ref / z.hi - 1; if (dist > far || (touched !== null && dist > 0.04)) continue; const mid = (z.hi + z.lo) / 2, entry = Math.min(ref, mid), g = goals(z, entry, peak); out.push({ z, state: dist <= 0 ? "in" : "wait", dist, entry, peak, touched, risk: 1 - z.stop / entry, ...g }); }
  // چند شکست پشت هم گاهی یک محدوده را تکرار می‌کند؛ تازه‌ترین می‌ماند
  return out.reverse().filter((x, i, a) => a.findIndex((y) => Math.abs(y.z.lo / x.z.lo - 1) < 0.004) === i).sort((x, y) => x.dist - y.dist);
}
// ---------- تأیید در تایم پایین ----------
export type Conf = { s: "none" | "broke" | "go" | "gone"; text: string; z: Zone | null };
/** b: کندل‌های ۵ دقیقه (صعودی؛ برای نزولی وارونه بده). بعد از رسیدن به محدوده بزرگ باید همان الگو تکرار شود */
export function confirm(b: Bars, big: { hi: number; stop: number }): Conf {
  const n = b.c.length; let t0 = -1; for (let i = 0; i < n; i++) if (b.l[i] <= big.hi) { t0 = i; break; } if (t0 < 0) return { s: "none", text: "قیمت هنوز وارد محدوده نشده", z: null }; let low = t0; for (let i = t0; i < n; i++) if (b.l[i] < b.l[low]) low = i; if (b.c[n - 1] < big.stop) return { s: "gone", text: "محدوده شکست؛ معامله باطل است", z: null };
  const Z = zones(b, FIVE).filter((z) => z.brk > low && z.to >= low && b.l[z.to] <= big.hi * 1.02), z = Z.filter((x) => x.brk === Z[Z.length - 1]?.brk)[0]; if (!z) return { s: "none", text: "در محدوده است؛ هنوز سقف کوچکی در ۵ دقیقه نشکسته", z: null };
  let back = -1; for (let i = z.brk + 1; i < n; i++) { if (b.c[i] < z.stop) return { s: "none", text: "الگوی ۵ دقیقه باطل شد؛ منتظر الگوی بعدی باش", z: null }; if (back < 0 && b.l[i] <= z.hi) back = i; } const p = b.c[n - 1]; if (p > big.hi * 1.02 && back < 0) return { s: "gone", text: "قیمت از محدوده بزرگ دور شد؛ دنبالش نرو", z };
  return back < 0 ? { s: "broke", text: "سقف ۵ دقیقه شکست؛ منتظر برگشت به محدوده کوچک باش", z } : p <= z.hi * 1.01 ? { s: "go", text: "الگو در ۵ دقیقه کامل شد؛ وقت بررسی ورود است", z } : { s: "gone", text: "ورود ۵ دقیقه انجام شد و قیمت دور شده؛ دنبالش نرو", z };
}
// ---------- ساخت کندل ----------
/** T: [ثانیه از نیمه‌شب، قیمت] به ترتیب زمان. k: ضریب تعدیل آن روز */
export function candles(day: string, T: [number, number][], min: number, k = 1): Bars { const o: Bars = { d: [], o: [], h: [], l: [], c: [] }; let cur = ""; for (const [s, p0] of T) { const p = p0 * k, m = Math.floor(s / 60 / min) * min, key = `${day} ${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; if (key !== cur) { cur = key; o.d.push(key); o.o.push(p); o.h.push(p); o.l.push(p); o.c.push(p); } else { const i = o.d.length - 1; if (p > o.h[i]) o.h[i] = p; if (p < o.l[i]) o.l[i] = p; o.c[i] = p; } } return o; }
export function join(L: Bars[]): Bars { return { d: L.flatMap((x) => x.d), o: L.flatMap((x) => x.o), h: L.flatMap((x) => x.h), l: L.flatMap((x) => x.l), c: L.flatMap((x) => x.c) }; }
export function hourly(b: Bars): Bars { const o: Bars = { d: [], o: [], h: [], l: [], c: [] }; let cur = ""; b.d.forEach((d, i) => { const key = d.slice(0, 13) + ":00"; if (key !== cur) { cur = key; o.d.push(key); o.o.push(b.o[i]); o.h.push(b.h[i]); o.l.push(b.l[i]); o.c.push(b.c[i]); } else { const q = o.d.length - 1; o.h[q] = Math.max(o.h[q], b.h[i]); o.l[q] = Math.min(o.l[q], b.l[i]); o.c[q] = b.c[i]; } }); return o; }
// ---------- آزمون تاریخی ----------
export const ZHOLD = 90; type Res = { r: number; t1: boolean; t2: boolean; days: number; open?: boolean; end?: string };
/** خروج واقع‌بینانه: گپ زیر حد ضرر به قیمت باز شدن فروخته می‌شود و روز صف فروش قفل اصلاً فروختنی نیست */
export function trade(b: Bars, i0: number, e: number, stop: number, t1: number, t2: number, cost: number): Res | null {
  const d = 1 - stop / e, be = e * (1 + cost), n = b.c.length, end = Math.min(n - 1, i0 + ZHOLD), R = (x: number, k: number, a: boolean, z: boolean): Res => ({ r: (x / e - 1 - cost) / d, t1: a, t2: z, days: k - i0 }); let s = stop, got = false; for (let k = i0; k <= end; k++) { const lock = k > 0 && b.h[k] === b.l[k] && b.c[k] < b.c[k - 1] * 0.985; if (b.l[k] <= s && !lock) { const x = k === i0 ? s : Math.min(b.o[k], s); return R(x, k, got, false); } if (k > i0) { if (b.h[k] >= t2) return R(Math.max(t2, b.o[k]), k, true, true); if (!got && b.h[k] >= t1) { got = true; s = Math.max(s, be); if (b.c[k] < s) return R(b.c[k], k, true, false); } } } return end < i0 + ZHOLD ? null : R(b.c[end], end, got, false);
}
/** سهمی که بیشتر روزهای اخیرش بی‌تغییر بوده (متوقف یا صف قفل)، یا امروز در صف خرید قفل است، خریدنی نیست. بدون این شرط، نوسان «نزدیک صفر» سهم متوقف، سود به ریسک را میلیونی نشان می‌دهد */
export const LOWVOL = 0.004; export const buyable = (b: Bars, i: number, a: number): boolean => { if (i < 21 || a < LOWVOL) return false; let same = 0; for (let k = i - 20; k < i; k++) if (b.h[k] === b.l[k]) same++; return same <= 7 && !(b.h[i] === b.l[i] && b.c[i] > b.c[i - 1] * 1.015); };
/** همان شرط فهرست زنده: پس از کارمزد دست‌کم ۰٫۳ برابر تا هدف اول و ۱٫۵ برابر تا هدف بعدی */
export const worth = (e: number, stop: number, t1: number, t2: number, fee: number): { n1: number; n2: number; ok: boolean } => { const r = Math.abs(1 - stop / e) + fee, n1 = (Math.abs(t1 / e - 1) - fee) / r, n2 = (Math.abs(t2 / e - 1) - fee) / r; return { n1, n2, ok: n1 > 0.3 && n2 >= 1.5 }; };
/** نتیجه به تفکیک گروه دارایی */
const byGroup = (L: T[], B: number[]): Cell[] => [...new Set(L.map((x) => x.g!))].map((g) => { const I = L.flatMap((x, i) => (x.g === g ? [i] : [])); return { y: g, n: I.length, r: mean(I.map((i) => L[i].r))!, base: mean(I.map((i) => B[i]))! }; });
/** نتیجه به تفکیک سال شمسی */
const yearly = (L: { d: string; r: number }[], B: number[], key = (d: string) => String(toJ(d)[0])) => { const Y = new Map<string, [number, number, number]>(); L.forEach((x, i) => { const y = key(x.d), a = Y.get(y) ?? Y.set(y, [0, 0, 0]).get(y)!; a[0]++; a[1] += x.r; a[2] += B[i]; }); return [...Y].sort().map(([y, a]) => ({ y, n: a[0], r: a[1] / a[0], base: a[2] / a[0] })); };
export type ZMode = "limit" | "conf"; export type ZRow = { kind: ZKind; mode: ZMode; n: number; weeks: number; win: number; t1: number; t2: number; rr: number; r: number; base: number; edge: number; t: Num; risk: number; days: number; fee: number; years: Cell[]; groups?: Cell[]; bare?: { n: number; r: number; base: number } }; type Cell = { y: string; n: number; r: number; base: number };
export type ZTest = { rows: ZRow[]; from: string; to: string; stocks: number };
/** limit: سفارش وسط محدوده. conf: بعد از رسیدن به محدوده، اولین روزی که بالای سقف روز قبل بسته شود، خرید روز بعد (جانشین روزانه تأیید ۵ دقیقه).
 *  پایه: خرید همه سهم‌ها در همان روز با همان حد ضرر (چند برابر نوسان خود سهم) و همان هدف‌ها. */
type T = { d: string; kind: ZKind; mode: ZMode; k: number; a: number; z: number; f: number; g?: string; s?: string; e?: number; stop?: number; p1?: number; p2?: number } & Res;
export const zoneTest = (H: Record<string, Bars>, cost: number): ZTest => bareIn(dayTest(H, cost, true), dayTest(H, cost, false));
/** همان آزمون بدون قاعده انتقال؛ تنها فرق دو ستون همین یک قاعده است */
const bareIn = (a: ZTest, b: ZTest): ZTest => ({ ...a, rows: a.rows.map((r, i) => ({ ...r, bare: { n: b.rows[i].n, r: b.rows[i].r, base: b.rows[i].base } })) });
function dayTest(H: Record<string, Bars>, cost: number, move: boolean): ZTest {
  const S = Object.values(H).filter((b) => b.c.length > 160).map((b) => ({ b, A: atr(b), ix: new Map(b.d.map((d, i) => [d, i])) })), all: T[] = []; let from = "9", to = "";
  for (const { b, A } of S) { if (b.d[100] < from) from = b.d[100]; if (b.d[b.d.length - 1] > to) to = b.d[b.d.length - 1]; const Z = zones(b, DAILY, move), used = { limit: new Set<number>(), conf: new Set<number>() }; for (const z of Z) { if (z.brk < 60) continue; let peak = b.h[z.brk]; const mid = (z.hi + z.lo) / 2, n = b.c.length; let touch = -1, doneL = false, doneC = false;
      const put = (mode: ZMode, i: number, e: number) => { if (used[mode].has(z.to) || !buyable(b, i, A[i - 1])) return; const g = goals(z, e, peak); if (!worth(e, z.stop, g.t1, g.t2, cost).ok) return; const x = trade(b, i, e, z.stop, g.t1, g.t2, cost); if (x && 1 - z.stop / e > 0.006) used[mode].add(z.to), all.push({ d: b.d[i], kind: z.kind, mode, k: (1 - z.stop / e) / A[i - 1], a: g.rr1, z: g.rr2, f: cost / (1 - z.stop / e), ...x }); };
      for (let i = z.brk + 1; i < n && i <= z.brk + ZLIFE && !(doneL && doneC); i++) { if (touch < 0) { if (b.l[i] <= z.hi) touch = i; else { peak = Math.max(peak, b.h[i]); continue; } } if (b.o[i] <= z.stop) break; if (!doneL && b.l[i] <= mid) { doneL = true; put("limit", i, Math.min(b.o[i], mid)); } if (b.c[i] < z.stop) break; if (!doneL && b.h[i] >= peak && i > touch) doneL = true;
        if (!doneC && i > touch && b.c[i] > b.h[i - 1] && i + 1 < n) { doneC = true; const e = b.o[i + 1]; if (e > z.stop * 1.006 && e < peak * 0.985 && e / b.c[i] - 1 < 0.028) put("conf", i + 1, e); } if (i - touch > 15) doneC = true; if (doneC && i - touch > 40) break; } } }
  const base = (x: T): number => { const o: number[] = []; for (const s of S) { const i = s.ix.get(x.d); if (i === undefined || !buyable(s.b, i, s.A[i - 1])) continue; const e = s.b.o[i], d = x.k * s.A[i - 1]; if (!(e > 0) || d >= 0.6) continue; const y = trade(s.b, i, e, e * (1 - d), e * (1 + x.a * d), e * (1 + x.z * d), cost); if (y) o.push(y.r); } return mean(o) ?? 0; };
  return { rows: summary(all, base), from, to, stocks: S.length };
}
function summary(all: T[], base: (x: T) => number, key?: (d: string) => string): ZRow[] {
  const rows: ZRow[] = []; for (const kind of ["near", "origin"] as ZKind[]) for (const mode of ["limit", "conf"] as ZMode[]) { const L = all.filter((x) => x.kind === kind && x.mode === mode), B = L.map(base), W = new Map<number, number[]>(); L.forEach((x, i) => { const w = Math.floor(Date.parse(x.d.slice(0, 10)) / 6048e5); (W.get(w) ?? W.set(w, []).get(w)!).push(x.r - B[i]); }); const ex = [...W.values()].map((a) => mean(a)!), sd = std(ex), days = mean(L.map((x) => x.days)) ?? 0, k = ex.length * Math.min(1, 10 / Math.max(10, days)), m = (f: (x: T) => number) => mean(L.map(f)) ?? 0; rows.push({ kind, mode, n: L.length, weeks: ex.length, win: m((x) => +(x.r > 0)), t1: m((x) => +x.t1), t2: m((x) => +x.t2), rr: m((x) => x.z), r: m((x) => x.r), base: mean(B) ?? 0, edge: mean(ex) ?? 0, t: k >= 5 && sd ? (mean(ex) ?? 0) / (sd / Math.sqrt(k)) : null, risk: 0, days, fee: m((x) => x.f), years: yearly(L, B, key), ...(L[0]?.g ? { groups: byGroup(L, B) } : {}) }); const i = rows.length - 1; rows[i].risk = m((x) => x.k); }
  return rows;
}
// ---------- آزمون یک‌ساعته با ورود ۵ دقیقه ----------
/** محدوده از کندل یک‌ساعته، ورود و خروج روی کندل ۵ دقیقه؛ همان روشی که خودش معامله می‌کند.
 *  limit: سفارش وسط محدوده. conf: تکرار همان الگو در ۵ دقیقه و خرید در برگشت به محدوده کوچک، حد ضرر زیر محدوده بزرگ.
 *  معامله باز در پایان داده، با آخرین قیمت حساب می‌شود؛ کنار گذاشتنش سودهای در راه را حذف می‌کرد.
 *  H: برای هر سهم کندل ۵ دقیقه هم‌مقیاس با روزانه (جلسه گم‌شده = یک کندل روزانه) و کندل روزانه برای سقف‌های قدیمی و معامله‌پذیری. */
export const HHOLD = 60; export type HIn = Record<string, { m5: Bars; day: Bars; cost?: number; g?: string }>;
/** any: پایه «هر زمان دیگر». صندوق‌های طلا با هم حرکت می‌کنند و مقایسه هم‌لحظه‌شان همیشه صفر می‌شود؛ برای صندوق، پایه خرید همان صندوق در همان ساعتِ همه روزهای دیگر است. */
export const hourTest = (H: HIn, cost: number, any = false): ZTest => bareIn(hTest(H, cost, true, any), hTest(H, cost, false, any));
function hEngine(H: HIn, cost0: number, move: boolean) {
  const S = Object.entries(H).filter(([, x]) => x.m5.c.length > 600).map(([name, { m5: b, day, cost = cost0, g }]) => {
    const n = b.c.length, h = hourly(b), end: number[] = [], hr = new Int32Array(n), ses = new Int32Array(n), first = new Map<string, number>(), lock = new Uint8Array(n); let q = -1, key = "", s = -1, dk = ""; for (let i = 0; i < n; i++) { const k = b.d[i].slice(0, 13), dd = k.slice(0, 10); if (k !== key) { key = k; q++; } hr[i] = q; end[q] = i; if (dd !== dk) { dk = dd; s++; first.set(dd, i); } ses[i] = s; }
    // روزی که کل دامنه‌اش یک قیمت و پایین‌تر از دیروز است صف فروش قفل است
    const F = [...first.values(), n]; for (let x = 1; x < F.length - 1; x++) { let hi = 0, lo = Infinity; for (let i = F[x]; i < F[x + 1]; i++) { hi = Math.max(hi, b.h[i]); lo = Math.min(lo, b.l[i]); } if (hi === lo && hi < b.c[F[x] - 1] * 0.985) for (let i = F[x]; i < F[x + 1]; i++) lock[i] = 1; }
    const A = atr(h), DA = atr(day), dm = pivots(day, DA, DAILY.minor); return { name, cost, g, b, h, end, hr, ses, first, lock, F, A, day, DA, di: new Map(day.d.map((d, i) => [d, i])), old: tops(day, DA, dm, DAILY.major) }; });
  type X = (typeof S)[number]; const all: T[] = [], late: MTrade[] = []; let from = "9", to = "";
  const run = (s: X, i0: number, e: number, stop: number, t1: number, t2: number): Res => { const { b, ses, lock, cost } = s, d = 1 - stop / e, be = e * (1 + cost), n = b.c.length, R = (x: number, k: number, a: boolean, z: boolean): Res => ({ r: (x / e - 1 - cost) / d, t1: a, t2: z, days: ses[k] - ses[i0], end: b.d[k] }); let st = stop, got = false, k = i0; for (; k < n && ses[k] - ses[i0] <= HHOLD; k++) { if (lock[k]) continue; if (b.l[k] <= st) return R(k === i0 ? st : Math.min(b.o[k], st), k, got, false); if (k > i0) { if (b.h[k] >= t2) return R(Math.max(t2, b.o[k]), k, true, true); if (!got && b.h[k] >= t1) { got = true; st = Math.max(st, be); if (b.c[k] < st) return R(b.c[k], k, true, false); } } } return { ...R(b.c[k - 1], k - 1, got, false), open: k === n }; };
  const can = (s: X, i: number): boolean => { const x = s.di.get(s.b.d[i].slice(0, 10)); return x !== undefined && x > 0 && buyable(s.day, x, s.DA[x - 1]) && s.hr[i] > 0 && s.A[s.hr[i] - 1] > 0.001; };
  for (const s of S) { const { b, h, end, hr, cost } = s, n = b.c.length, Z5 = zones(b, FIVE); if (b.d[0] < from) from = b.d[0]; if (b.d[n - 1] > to) to = b.d[n - 1]; const used = { limit: new Set<number>(), conf: new Set<number>() }, seen = new Set<number>();
    for (const z of zones(h, HOURLY, move)) { if (z.brk < 40) continue; let peak = h.h[z.brk], touch = -1, low = -1, doneL = false, doneC = false, pend: Zone | null = null; const mid = (z.hi + z.lo) / 2, i1 = end[z.brk] + 1; let p5 = Z5.findIndex((x) => x.brk >= i1); if (p5 < 0) p5 = Z5.length;
      // خریدار دیر: محدوده را نمی‌شناسد. شکست سقف را می‌بیند و صبح جلسه بعد می‌خرد؛ حد ضررش زیر کف کل حرکت است. هدف: نزدیک‌ترین سقف قدیمی با سود دست‌کم برابر ریسک، وگرنه دو برابر ریسک
      const q0 = s.F[s.ses[i1 - 1] + 1]; if (z.kind === "near" && !seen.has(z.brk) && q0 < n && can(s, q0)) { seen.add(z.brk); const e = b.o[q0], di = s.di.get(b.d[q0].slice(0, 10))!, st = z.leg * (1 - BUF * s.A[z.brk]), t = [...z.targets, ...s.old.filter((x) => x.at < di).map((x) => x.p)].filter((x) => x - e >= e - st).sort((x, y) => x - y)[0] ?? e + 2 * (e - st); if (e > st * 1.006) late.push({ s: s.name, d: b.d[q0], e, stop: st, ...pickR(run(s, q0, e, st, t, t)) }); }
      const put = (mode: ZMode, i: number, e: number) => { if (used[mode].has(z.to) || !can(s, i) || e <= z.stop * 1.006 || e >= peak * 0.985) return; const di = s.di.get(b.d[i].slice(0, 10))!, g = goals({ ...z, targets: [...z.targets, ...s.old.filter((x) => x.at < di).map((x) => x.p)] }, e, peak); if (!worth(e, z.stop, g.t1, g.t2, cost).ok) return; used[mode].add(z.to); all.push({ d: b.d[i], kind: z.kind, mode, s: s.name, g: s.g, e, stop: z.stop, p1: g.t1, p2: g.t2, k: (1 - z.stop / e) / s.A[hr[i] - 1], a: g.rr1, z: g.rr2, f: cost / (1 - z.stop / e), ...run(s, i, e, z.stop, g.t1, g.t2) }); };
      for (let i = i1; i < n && hr[i] <= z.brk + ZLIFE && !(doneL && doneC); i++) { if (touch < 0) { if (b.l[i] <= z.hi) { touch = low = i; } else { peak = Math.max(peak, b.h[i]); continue; } } if (b.o[i] <= z.stop) break;
        if (!doneL && b.l[i] <= mid) { doneL = true; put("limit", i, Math.min(b.o[i], mid)); }
        for (; p5 < Z5.length && Z5[p5].brk < i; p5++) { const x = Z5[p5]; if (x.brk > low && x.to >= low && b.l[x.to] <= z.hi * 1.02 && pend?.brk !== x.brk) pend = x; }
        if (pend && !doneC && b.l[i] <= pend.hi) { const e = Math.min(b.o[i], pend.hi); if (e <= z.hi * 1.02) { doneC = true; put("conf", i, e); } }
        if (b.c[i] < z.stop) break; if (b.l[i] < b.l[low]) low = i; if (pend && (b.c[i] < pend.stop || pend.to < low)) pend = null; if (b.h[i] >= z.hi + 0.5 * (peak - z.hi)) break; } } }
  // پایه: خرید همه سهم‌ها در همان لحظه، با همان حد ضرر (چند برابر نوسان یک‌ساعته خود سهم) و همان هدف‌ها
  const base = (x: T): number => { const o: number[] = [], dd = x.d.slice(0, 10); for (const s of S) { let i = s.first.get(dd); if (i === undefined) continue; while (i < s.b.c.length - 1 && s.b.d[i] < x.d && s.b.d[i + 1].slice(0, 10) === dd) i++; if (!can(s, i)) continue; const e = s.b.o[i], d = x.k * s.A[s.hr[i] - 1]; if (d >= 0.6 || !(e > 0)) continue; o.push(run(s, i, e, e * (1 - d), e * (1 + x.a * d), e * (1 + x.z * d)).r); } return mean(o) ?? 0; };
  // پایه «هر زمان دیگر»: همان دارایی، همان ساعت، همه جلسه‌های دیگر دوره
  const memo = new Map<string, number>(), anyBase = (x: T): number => { const s = S.find((q) => q.name === x.s)!, key = [x.s, x.d, x.k.toFixed(4), x.a.toFixed(3), x.z.toFixed(3)].join("|"), m = memo.get(key); if (m !== undefined) return m; const o: number[] = [], hm = x.d.slice(11); for (let q = 12; q < s.F.length - 1; q++) { let i = s.F[q]; while (i + 1 < s.F[q + 1] && s.b.d[i].slice(11) < hm) i++; if (s.b.d[i].slice(0, 10) === x.d.slice(0, 10) || !can(s, i)) continue; const e = s.b.o[i], d = x.k * s.A[s.hr[i] - 1]; if (d >= 0.6 || !(e > 0)) continue; o.push(run(s, i, e, e * (1 - d), e * (1 + x.a * d), e * (1 + x.z * d)).r); } const v = mean(o) ?? 0; memo.set(key, v); return v; };
  return { S, all, late, base, anyBase, run, from: from.slice(0, 10), to: to.slice(0, 10) };
}
function hTest(H: HIn, cost: number, move: boolean, any: boolean): ZTest { const x = hEngine(H, cost, move); return { rows: summary(x.all, any ? x.anyBase : x.base, (d) => { const j = toJ(d.slice(0, 10)); return `${j[0]}/${String(j[1]).padStart(2, "0")}`; }), from: x.from, to: x.to, stocks: x.S.length }; }
const pickR = (x: Res) => ({ r: x.r, end: x.end!, open: x.open });
/** پول نهایی روش خودش (ورود ۵ دقیقه، هر دو محدوده) کنار خریدار دیر، نگه‌دارنده، طلا و درآمد ثابت */
export function hourMoney(H: HIn, cost: number, gold: Bars[], C: number, rf: number): Money { const x = hEngine(H, cost, true), mine = x.all.filter((t) => t.mode === "conf").map((t): MTrade => ({ s: t.s!, d: t.d, e: t.e!, stop: t.stop!, ...pickR(t) })); return money(Object.fromEntries(x.S.map((s) => [s.name, { day: s.day, cost: s.cost }])), mine, x.late, x.from, x.to, gold, C, rf); }
// ---------- کارنامه زنده ----------
/** یک سیگنال ثبت‌شده. ورود، حد ضرر و هدف‌ها لحظه ثبت قفل می‌شوند و دیگر عوض نمی‌شوند. c0: قیمت پایانی تعدیل‌شده روز ورود، برای هم‌مقیاس کردن بعد از سود نقدی یا افزایش سرمایه */
export type Fwd = { s: string; g: string; kind: ZKind; mode: ZMode; d: string; e: number; stop: number; t1: number; t2: number; c0: number; k: number; a: number; z: number; fee: number; r: number; base: number; hit1: boolean; hit2: boolean; days: number; open: boolean };
/** upto: برای هر نماد آخرین روزی که قبلاً بررسی شده. فقط سیگنال‌های بعد از آن اضافه می‌شود؛ سیگنالی که آن روز ثبت نشده، بعداً هم وارد کارنامه نمی‌شود. */
export function hourLedger(H: HIn, cost: number, since: string, upto: Record<string, string>, old: Fwd[]): { L: Fwd[]; upto: Record<string, string> } {
  const x = hEngine(H, cost, true), by = new Map(x.S.map((s) => [s.name, s])), close = (s: (typeof x.S)[number], d: string) => s.day.c[s.di.get(d) ?? -1] ?? 0, base = (f: Fwd) => { const t = { ...f, f: f.fee, t1: f.hit1, t2: f.hit2 } as unknown as T; return f.g === "stock" ? x.base(t) : x.anyBase(t); };
  const kept = old.map((f): Fwd => { const s = by.get(f.s); if (!f.open || !s) return f; const i = s.b.d.indexOf(f.d), c = close(s, f.d.slice(0, 10)); if (i < 0 || !c) return f; const m = c / f.c0, q = x.run(s, i, f.e * m, f.stop * m, f.t1 * m, f.t2 * m), n: Fwd = { ...f, r: q.r, hit1: q.t1, hit2: q.t2, days: q.days, open: !!q.open }; return { ...n, base: base(n) }; });
  const fresh = x.all.filter((t) => { const d = t.d.slice(0, 10); return d >= since && d > (upto[t.s!] ?? ""); }).map((t): Fwd => { const n: Fwd = { s: t.s!, g: t.g ?? "stock", kind: t.kind, mode: t.mode, d: t.d, e: t.e!, stop: t.stop!, t1: t.p1!, t2: t.p2!, c0: close(by.get(t.s!)!, t.d.slice(0, 10)), k: t.k, a: t.a, z: t.z, fee: t.f, r: t.r, base: 0, hit1: t.t1, hit2: t.t2, days: t.days, open: !!t.open }; return { ...n, base: base(n) }; });
  return { L: [...kept, ...fresh].sort((a, b) => (a.d < b.d ? -1 : 1)), upto: { ...upto, ...Object.fromEntries(x.S.map((s) => [s.name, s.b.d[s.b.d.length - 1].slice(0, 10)])) } };
}
// ---------- جستجوی کل بازار ----------
export type View = { dir: 1 | -1; kind: ZKind; both: boolean; base: boolean; moved: boolean; state: ZState; dist: number; lo: number; hi: number; level: number; entry: number; stop: number; t1: number; t2: number; all: number[]; open: boolean; risk: number; rr1: number; rr2: number; from: string; brk: string };
/** عددها به قیمت واقعی؛ در نزولی «بالای محدوده» یعنی حد ضرر بالاست */
export function view(x: Live, d: string[], dir: 1 | -1): View { const p = (v: number) => (dir > 0 ? v : 1 / v), a = p(x.z.lo), b = p(x.z.hi), entry = p(x.entry), stop = p(x.z.stop), t1 = p(x.t1), t2 = p(x.t2), risk = Math.abs(1 - stop / entry); return { dir, kind: x.z.kind, both: x.z.both, base: x.z.base, moved: x.z.moved, state: x.state, dist: Math.max(0, x.dist), lo: Math.min(a, b), hi: Math.max(a, b), level: p(x.z.level), entry, stop, t1, t2, all: x.all.map(p), open: x.open, risk, rr1: Math.abs(t1 / entry - 1) / risk, rr2: Math.abs(t2 / entry - 1) / risk, from: d[x.z.from], brk: d[x.z.brk] }; }
export const withRef = (b: Bars, ref: number): Bars => (Math.abs(ref / b.c[b.c.length - 1] - 1) < 1e-6 ? b : { d: [...b.d, "now"], o: [...b.o, ref], h: [...b.h, ref], l: [...b.l, ref], c: [...b.c, ref] });
export function look(b0: Bars, ref: number, both: boolean, sc: Scale = DAILY, far = 0.1): View[] { const b = withRef(b0, ref), up = live(b, ref, sc, far).map((x) => view(x, b.d, 1)); return both ? [...up, ...live(flip(b), 1 / ref, sc, far).map((x) => view(x, b.d, -1))] : up; }
export const scanZones = (L: { s: string; b: Bars; ref: number; opt: boolean }[]): { s: string; v: View }[] => L.flatMap((x) => (x.b.c.length < 80 || !(x.ref > 0) || x.b.h.slice(-20).filter((h, i) => h === x.b.l[x.b.l.length - 20 + i]).length > 7 ? [] : look(x.b, x.ref, x.opt).map((v) => ({ s: x.s, v }))));
/** محدوده‌های قبلی برای مقایسه چشمی روی چارت: از شروع اصلاح تا اولین برگشت */
export type Past = { a: number; z: number; from: string; to: string; hit: boolean };
export function past(b0: Bars, dir: 1 | -1, sc: Scale, k = 4): Past[] { const b = dir > 0 ? b0 : flip(b0), n = b.c.length, seen = new Set<number>(), out: Past[] = []; for (const z of zones(b, sc).reverse()) { if (seen.has(z.to) || out.length >= k) continue; seen.add(z.to); let e = -1; for (let i = z.brk + 1; i < n; i++) if (b.l[i] <= z.hi) { e = i; break; } const p = (x: number) => (dir > 0 ? x : 1 / x), a = p(z.lo), q = p(z.hi); out.push({ a: Math.min(a, q), z: Math.max(a, q), from: b.d[z.from], to: b.d[e < 0 ? n - 1 : Math.min(n - 1, e + 2)], hit: e >= 0 }); } return out; }
/** هدف‌های محدوده یک‌ساعته با سقف‌های قدیمی روزانه کامل می‌شود؛ ۳۰ جلسه برای دیدن سقف‌های بعدی کافی نیست */
export function widen(v: View, day: View): View { const s = v.dir, up = [...v.all.slice(1), day.level, ...day.all].filter((x) => s * (x / v.t1 - 1) > 0.01).sort((a, b) => s * (a - b)).filter((x, i, a) => !i || Math.abs(x / a[i - 1] - 1) > 0.01); return up.length ? { ...v, all: [v.t1, ...up], t2: up[0], open: false, rr2: Math.abs(up[0] / v.entry - 1) / v.risk } : v; }
