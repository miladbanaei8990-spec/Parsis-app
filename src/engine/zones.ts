// استراتژی شخصی: برگشت قیمت به اصلاحی که پیش از شکست سقف (یا کف) ساخته شده.
// دو محدوده: «پیش از شکست» = آخرین اصلاح قبل از شکست، «اوریجین» = اولین اصلاح ابتدای همان حرکت.
// حد ضرر زیر کل محدوده، هدف اول سقف موجِ شکست (قله‌ای که قیمت از آن برگشته)، هدف‌های بعدی سقف‌های قدیمی بالاتر. در هدف اول چیزی فروخته نمی‌شود؛ حد ضرر سربه‌سر می‌شود.
// همه‌چیز علّی است: در کندل t فقط داده تا همان کندل دیده می‌شود. برای کف‌های شکسته، همین کد روی قیمت وارونه (۱ تقسیم بر قیمت) اجرا می‌شود.
import { Num, mean, std } from "./math";
export type Bars = { d: string[]; o: number[]; h: number[]; l: number[]; c: number[] };
export type ZKind = "near" | "origin"; export type Zone = { kind: ZKind; lo: number; hi: number; from: number; to: number; brk: number; level: number; stop: number; targets: number[]; both: boolean };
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
/** همه محدوده‌های صعودی. brk: کندل شکست (رد شدن سایه کافی است)؛ محدوده از کندل بعد از آن قابل معامله است.
 *  اگر بین کف و شکست اصلاحی نباشد، خود کف محدوده است و هر دو نقش را دارد؛ سقفش از دوسوم راه کف تا سقف شکسته بالاتر نمی‌رود. */
export function zones(b: Bars, sc: Scale = DAILY): Zone[] {
  const A = atr(b), m = pivots(b, A, sc.minor), M = tops(b, A, m, sc.major), out: Zone[] = []; let k = 0, open: Piv[] = []; const old: Piv[] = [];
  for (let t = 1; t < b.c.length; t++) { while (k < M.length && M[k].at < t) { open.push(M[k]); old.push(M[k]); k++; }
    const hit = open.filter((x) => b.h[t] > x.p); if (!hit.length) continue; open = open.filter((x) => b.h[t] <= x.p); const H = hit.reduce((a, x) => (x.i > a.i ? x : a)); // آخرین سقف مهمی که شکست
    let L = bear(b, H.i) ? H.i : H.i + 1; for (let q = L + 1; q <= t; q++) if (b.l[q] < b.l[L]) L = q; if (L >= t) continue; const C: [number, number][] = []; let pre = -1; for (let q = 0; q < m.length; q++) { const h = m[q - 1], l = m[q]; if (l.up && l.i > H.i && l.i < L) pre = l.i; if (h?.up && !l.up && h.i > L && l.at <= t && l.p > b.l[L]) C.push([h.i, l.i]); }
    const make = (kind: ZKind, f: number, z: number, both: boolean, hi = b.h[f]) => { const lo = b.l[z], stop = lo * (1 - BUF * A[t]); if (!(hi > lo) || hi >= H.p * 0.997) return; out.push({ kind, lo, hi, from: f, to: z, brk: t, level: H.p, stop, both, targets: [H.p, ...old.filter((x) => x.p > H.p * 1.01).map((x) => x.p)].sort((x, y) => x - y) }); };
    if (C.length) { make("near", ...C[C.length - 1], C.length === 1); if (C.length > 1) make("origin", ...C[0], false); } else { const lo = b.l[L]; let f = pre >= 0 ? pre : Math.max(H.i, L - 1); if (pre < 0) while (f > H.i && b.h[f] < lo * (1 + 1.2 * A[t])) f--; make("near", f, L, true, Math.min(b.h[f], lo + (2 / 3) * (H.p - lo))); } }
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
export const ZHOLD = 90; type Res = { r: number; t1: boolean; t2: boolean; days: number };
/** خروج واقع‌بینانه: گپ زیر حد ضرر به قیمت باز شدن فروخته می‌شود و روز صف فروش قفل اصلاً فروختنی نیست */
export function trade(b: Bars, i0: number, e: number, stop: number, t1: number, t2: number, cost: number): Res | null {
  const d = 1 - stop / e, be = e * (1 + cost), n = b.c.length, end = Math.min(n - 1, i0 + ZHOLD), R = (x: number, k: number, a: boolean, z: boolean): Res => ({ r: (x / e - 1 - cost) / d, t1: a, t2: z, days: k - i0 }); let s = stop, got = false; for (let k = i0; k <= end; k++) { const lock = k > 0 && b.h[k] === b.l[k] && b.c[k] < b.c[k - 1] * 0.985; if (b.l[k] <= s && !lock) { const x = k === i0 ? s : Math.min(b.o[k], s); return R(x, k, got, false); } if (k > i0) { if (b.h[k] >= t2) return R(Math.max(t2, b.o[k]), k, true, true); if (!got && b.h[k] >= t1) { got = true; s = Math.max(s, be); if (b.c[k] < s) return R(b.c[k], k, true, false); } } } return end < i0 + ZHOLD ? null : R(b.c[end], end, got, false);
}
/** سهمی که بیشتر روزهای اخیرش بی‌تغییر بوده (متوقف یا صف قفل)، یا امروز در صف خرید قفل است، خریدنی نیست. بدون این شرط، نوسان «نزدیک صفر» سهم متوقف، سود به ریسک را میلیونی نشان می‌دهد */
export const LOWVOL = 0.004; export const buyable = (b: Bars, i: number, a: number): boolean => { if (i < 21 || a < LOWVOL) return false; let same = 0; for (let k = i - 20; k < i; k++) if (b.h[k] === b.l[k]) same++; return same <= 7 && !(b.h[i] === b.l[i] && b.c[i] > b.c[i - 1] * 1.015); };
/** همان شرط فهرست زنده: پس از کارمزد دست‌کم ۰٫۳ برابر تا هدف اول و ۱٫۵ برابر تا هدف بعدی */
export const worth = (e: number, stop: number, t1: number, t2: number, fee: number): { n1: number; n2: number; ok: boolean } => { const r = Math.abs(1 - stop / e) + fee, n1 = (Math.abs(t1 / e - 1) - fee) / r, n2 = (Math.abs(t2 / e - 1) - fee) / r; return { n1, n2, ok: n1 > 0.3 && n2 >= 1.5 }; };
export type ZMode = "limit" | "conf"; export type ZRow = { kind: ZKind; mode: ZMode; n: number; weeks: number; win: number; t1: number; t2: number; rr: number; r: number; base: number; edge: number; t: Num; risk: number; days: number };
export type ZTest = { rows: ZRow[]; from: string; to: string; stocks: number };
/** limit: سفارش وسط محدوده. conf: بعد از رسیدن به محدوده، اولین روزی که بالای سقف روز قبل بسته شود، خرید روز بعد (جانشین روزانه تأیید ۵ دقیقه).
 *  پایه: خرید همه سهم‌ها در همان روز با همان حد ضرر (چند برابر نوسان خود سهم) و همان هدف‌ها. */
export function zoneTest(H: Record<string, Bars>, cost: number): ZTest {
  type T = { d: string; kind: ZKind; mode: ZMode; k: number; a: number; z: number } & Res; const S = Object.values(H).filter((b) => b.c.length > 160).map((b) => ({ b, A: atr(b), ix: new Map(b.d.map((d, i) => [d, i])) })), all: T[] = []; let from = "9", to = "";
  for (const { b, A } of S) { if (b.d[100] < from) from = b.d[100]; if (b.d[b.d.length - 1] > to) to = b.d[b.d.length - 1]; const Z = zones(b), used = { limit: new Set<number>(), conf: new Set<number>() }; for (const z of Z) { if (z.brk < 60) continue; let peak = b.h[z.brk]; const mid = (z.hi + z.lo) / 2, n = b.c.length; let touch = -1, doneL = false, doneC = false;
      const put = (mode: ZMode, i: number, e: number) => { if (used[mode].has(z.to) || !buyable(b, i, A[i - 1])) return; const g = goals(z, e, peak); if (!worth(e, z.stop, g.t1, g.t2, cost).ok) return; const x = trade(b, i, e, z.stop, g.t1, g.t2, cost); if (x && 1 - z.stop / e > 0.006) used[mode].add(z.to), all.push({ d: b.d[i], kind: z.kind, mode, k: (1 - z.stop / e) / A[i - 1], a: g.rr1, z: g.rr2, ...x }); };
      for (let i = z.brk + 1; i < n && i <= z.brk + ZLIFE && !(doneL && doneC); i++) { if (touch < 0) { if (b.l[i] <= z.hi) touch = i; else { peak = Math.max(peak, b.h[i]); continue; } } if (b.o[i] <= z.stop) break; if (!doneL && b.l[i] <= mid) { doneL = true; put("limit", i, Math.min(b.o[i], mid)); } if (b.c[i] < z.stop) break; if (!doneL && b.h[i] >= peak && i > touch) doneL = true;
        if (!doneC && i > touch && b.c[i] > b.h[i - 1] && i + 1 < n) { doneC = true; const e = b.o[i + 1]; if (e > z.stop * 1.006 && e < peak * 0.985 && e / b.c[i] - 1 < 0.028) put("conf", i + 1, e); } if (i - touch > 15) doneC = true; if (doneC && i - touch > 40) break; } } }
  const base = (x: T): number => { const o: number[] = []; for (const s of S) { const i = s.ix.get(x.d); if (i === undefined || !buyable(s.b, i, s.A[i - 1])) continue; const e = s.b.o[i], d = x.k * s.A[i - 1]; if (!(e > 0) || d >= 0.6) continue; const y = trade(s.b, i, e, e * (1 - d), e * (1 + x.a * d), e * (1 + x.z * d), cost); if (y) o.push(y.r); } return mean(o) ?? 0; };
  const rows: ZRow[] = []; for (const kind of ["near", "origin"] as ZKind[]) for (const mode of ["limit", "conf"] as ZMode[]) { const L = all.filter((x) => x.kind === kind && x.mode === mode), B = L.map(base), W = new Map<number, number[]>(); L.forEach((x, i) => { const w = Math.floor(Date.parse(x.d) / 6048e5); (W.get(w) ?? W.set(w, []).get(w)!).push(x.r - B[i]); }); const ex = [...W.values()].map((a) => mean(a)!), sd = std(ex), days = mean(L.map((x) => x.days)) ?? 0, k = ex.length * Math.min(1, 10 / Math.max(10, days)), m = (f: (x: T) => number) => mean(L.map(f)) ?? 0; rows.push({ kind, mode, n: L.length, weeks: ex.length, win: m((x) => +(x.r > 0)), t1: m((x) => +x.t1), t2: m((x) => +x.t2), rr: m((x) => x.z), r: m((x) => x.r), base: mean(B) ?? 0, edge: mean(ex) ?? 0, t: k >= 5 && sd ? (mean(ex) ?? 0) / (sd / Math.sqrt(k)) : null, risk: 0, days }); const i = rows.length - 1; rows[i].risk = m((x) => x.k); }
  return { rows, from, to, stocks: S.length };
}
// ---------- جستجوی کل بازار ----------
export type View = { dir: 1 | -1; kind: ZKind; both: boolean; state: ZState; dist: number; lo: number; hi: number; level: number; entry: number; stop: number; t1: number; t2: number; all: number[]; open: boolean; risk: number; rr1: number; rr2: number; from: string; brk: string };
/** عددها به قیمت واقعی؛ در نزولی «بالای محدوده» یعنی حد ضرر بالاست */
export function view(x: Live, d: string[], dir: 1 | -1): View { const p = (v: number) => (dir > 0 ? v : 1 / v), a = p(x.z.lo), b = p(x.z.hi), entry = p(x.entry), stop = p(x.z.stop), t1 = p(x.t1), t2 = p(x.t2), risk = Math.abs(1 - stop / entry); return { dir, kind: x.z.kind, both: x.z.both, state: x.state, dist: Math.max(0, x.dist), lo: Math.min(a, b), hi: Math.max(a, b), level: p(x.z.level), entry, stop, t1, t2, all: x.all.map(p), open: x.open, risk, rr1: Math.abs(t1 / entry - 1) / risk, rr2: Math.abs(t2 / entry - 1) / risk, from: d[x.z.from], brk: d[x.z.brk] }; }
export const withRef = (b: Bars, ref: number): Bars => (Math.abs(ref / b.c[b.c.length - 1] - 1) < 1e-6 ? b : { d: [...b.d, "now"], o: [...b.o, ref], h: [...b.h, ref], l: [...b.l, ref], c: [...b.c, ref] });
export function look(b0: Bars, ref: number, both: boolean, sc: Scale = DAILY, far = 0.1): View[] { const b = withRef(b0, ref), up = live(b, ref, sc, far).map((x) => view(x, b.d, 1)); return both ? [...up, ...live(flip(b), 1 / ref, sc, far).map((x) => view(x, b.d, -1))] : up; }
export const scanZones = (L: { s: string; b: Bars; ref: number; opt: boolean }[]): { s: string; v: View }[] => L.flatMap((x) => (x.b.c.length < 80 || !(x.ref > 0) || x.b.h.slice(-20).filter((h, i) => h === x.b.l[x.b.l.length - 20 + i]).length > 7 ? [] : look(x.b, x.ref, x.opt).map((v) => ({ s: x.s, v }))));
/** محدوده‌های قبلی برای مقایسه چشمی روی چارت: از شروع اصلاح تا اولین برگشت */
export type Past = { a: number; z: number; from: string; to: string; hit: boolean };
export function past(b0: Bars, dir: 1 | -1, sc: Scale, k = 4): Past[] { const b = dir > 0 ? b0 : flip(b0), n = b.c.length, seen = new Set<number>(), out: Past[] = []; for (const z of zones(b, sc).reverse()) { if (seen.has(z.to) || out.length >= k) continue; seen.add(z.to); let e = -1; for (let i = z.brk + 1; i < n; i++) if (b.l[i] <= z.hi) { e = i; break; } const p = (x: number) => (dir > 0 ? x : 1 / x), a = p(z.lo), q = p(z.hi); out.push({ a: Math.min(a, q), z: Math.max(a, q), from: b.d[z.from], to: b.d[e < 0 ? n - 1 : Math.min(n - 1, e + 2)], hit: e >= 0 }); } return out; }
/** هدف‌های محدوده یک‌ساعته با سقف‌های قدیمی روزانه کامل می‌شود؛ ۳۰ جلسه برای دیدن سقف‌های بعدی کافی نیست */
export function widen(v: View, day: View): View { const s = v.dir, up = [...v.all.slice(1), day.level, ...day.all].filter((x) => s * (x / v.t1 - 1) > 0.01).sort((a, b) => s * (a - b)).filter((x, i, a) => !i || Math.abs(x / a[i - 1] - 1) > 0.01); return up.length ? { ...v, all: [v.t1, ...up], t2: up[0], open: false, rr2: Math.abs(up[0] / v.entry - 1) / v.risk } : v; }
