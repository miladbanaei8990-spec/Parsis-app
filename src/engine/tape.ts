// اردر فلو از ریز معاملات واقعی: دلتا، واگرایی با کندل، معامله‌های درشت و حجم در هر قیمت.
// بورس شروع‌کننده معامله را اعلام نمی‌کند؛ طرف هر معامله از حرکت قیمت تخمین زده می‌شود (قاعده تیک).
/** یک جلسه به ترتیب زمان. t: ثانیه از نیمه‌شب، p: قیمت خام، v: تعداد */
/** rough: از عکس‌های لحظه‌ای تابلو ساخته شده؛ هر ردیف جمع چند معامله است و اندازه تک‌معامله ندارد */
export type Tape = { rough?: boolean; d: string; t: Uint32Array; p: Float64Array; v: Float64Array };
export const LOCK = 600;
/** ۱ خرید فعال، ۱− فروش فعال، ۰ نامعلوم. بالاتر از قیمت متفاوت قبلی خرید و پایین‌تر فروش است.
 *  اولین قیمت روز (پیش‌گشایش) و قیمتی که دست‌کم ده دقیقه یک‌سره ثابت مانده (صف یا بی‌تحرکی) جهت ندارد */
export function sides(x: Tape): Int8Array {
  const n = x.t.length, out = new Int8Array(n); let a = 0, prev = NaN;
  while (a < n) { let b = a; while (b + 1 < n && x.p[b + 1] === x.p[a]) b++; const s = Number.isNaN(prev) || x.t[b] - x.t[a] >= LOCK ? 0 : x.p[a] > prev ? 1 : -1; out.fill(s, a, b + 1); prev = x.p[a]; a = b + 1; }
  return out;
}
export type Pt = { t: number; p: number; v: number; s: number; w: number };
/** ادغام: معامله‌های پشت هم با یک طرف در یک ثانیه، یک سفارش حساب می‌شود؛ قیمت میانگین وزنی است */
export function orders(x: Tape, merge: boolean): Pt[] { const S = sides(x), out: Pt[] = []; for (let i = 0; i < x.t.length; i++) { const q = out[out.length - 1], v = x.v[i], w = v * x.p[i]; if (merge && q && q.t === x.t[i] && q.s === S[i]) { q.v += v; q.w += w; q.p = q.w / q.v; } else out.push({ t: x.t[i], p: x.p[i], v, s: S[i], w }); } return out; }
export type Filter = { unit: "qty" | "val"; lo: number; hi: number; merge: boolean; auto: boolean; top: number; avg: number };
/** آستانه هوشمند: ارزش top‌اُمین معامله درشت هر جلسه، میانگین avg جلسه (۱۰، ۲۰ یا ۳۰) پیش از همان روز؛ اگر سابقه کمتر باشد، همان‌قدر که هست و دست‌کم LEAST جلسه. جلسه‌ای که کمتر از ۱۰۰ معامله با طرف معلوم دارد (صف قفل) در میانگین نمی‌آید */
export const LEAST = 5;
export function nth(O: Pt[], top: number): number | null { const L: number[] = []; let n = 0; for (const o of O) { if (!o.s) continue; n++; if (L.length < top || o.w > L[L.length - 1]) { let j = L.length; while (j > 0 && L[j - 1] < o.w) j--; L.splice(j, 0, o.w); if (L.length > top) L.pop(); } } return n >= 100 && L.length === top ? L[top - 1] : null; }
export type Candle = { time: number; day: string; o: number; h: number; l: number; c: number; buy: number; sell: number; neu: number; cum: number; i0: number; i1: number; tape: boolean; real: number | null; total: number };
export type Tick = { c: number; p: number; s: number; q: number; day: string; t: number; v: number; w: number; rough: boolean };
/** چند ماه معامله نزدیک یک میلیون ردیف است؛ ستونی نگه داشته می‌شود تا حافظه گوشی کم نیاید */
export class Ticks { n = 0; c = new Uint32Array(4096); t = new Uint32Array(4096); s = new Int8Array(4096); r = new Uint8Array(4096); p = new Float64Array(4096); q = new Float64Array(4096); v = new Float64Array(4096); w = new Float64Array(4096); constructor(private C: Candle[]) {}
  add(c: number, p: number, s: number, q: number, t: number, v: number, w: number, r: boolean) { if (this.n === this.c.length) for (const k of ["c", "t", "s", "r", "p", "q", "v", "w"] as const) { const o = this[k], z = new (o.constructor as new (n: number) => typeof o)(this.n * 2); z.set(o as never); (this as Record<string, unknown>)[k] = z; } const i = this.n++; this.c[i] = c; this.p[i] = p; this.s[i] = s; this.q[i] = q; this.t[i] = t; this.v[i] = v; this.w[i] = w; this.r[i] = r ? 1 : 0; }
  at(i: number): Tick { return { c: this.c[i], p: this.p[i], s: this.s[i], q: this.q[i], day: this.C[this.c[i]].day, t: this.t[i], v: this.v[i], w: this.w[i], rough: !!this.r[i] }; }
  list(): Tick[] { return Array.from({ length: this.n }, (_, i) => this.at(i)); } }
export type Flow = { C: Candle[]; T: Ticks; all: number; kept: number; /** آستانه هر جلسه به ریال؛ نبودنش یعنی سابقه کافی نیست */ th: Record<string, number> };
const at = (d: string, min: number) => Date.parse(d + "T00:00:00Z") / 1000 + min * 60;
export type Day = { d: string; o: number; h: number; l: number; c: number; vol: number | null; val: number | null; rv: number | null; rw: number | null };
/** tf به دقیقه؛ ۱۴۴۰ یعنی روزانه. قیمت کندل از همه معامله‌ها و حجم فقط از معامله‌های رد شده از فیلتر است.
 *  k: ضریب تعدیل هر جلسه. days: کندل‌های روزانه با خرید و فروش حقیقی، فقط برای نمای روزانه */
export function build(X: Tape[], k: Record<string, number>, tf: number, f: Filter, days: Day[] = []): Flow {
  const C: Candle[] = [], T = new Ticks(C); let all = 0, cum = 0; const qty = f.unit === "qty", daily = tf >= 1440, open = !f.auto && f.lo <= 0 && !(f.hi > 0), th: Flow["th"] = {}, H: number[] = [], by = new Map(X.map((x) => [x.d, x]));
  const blank = (day: string, time: number, p: number): Candle => ({ time, day, o: p, h: p, l: p, c: p, buy: 0, sell: 0, neu: 0, cum, i0: T.n, i1: T.n, tape: true, real: null, total: 0 });
  const eat = (x: Tape, m: Candle | null) => { const kk = k[x.d] ?? 1; let cur = m, key = -1;
    if (!m) for (let i = 0; i < x.t.length; i++) { const q = Math.floor(x.t[i] / 60 / tf), p = x.p[i] * kk; if (q !== key) { key = q; C.push(blank(x.d, at(x.d, q * tf), p)); } const c = C[C.length - 1]; c.h = Math.max(c.h, p); c.l = Math.min(c.l, p); c.c = p; }
    let ci = m ? C.length - 1 : C.findIndex((c) => c.day === x.d); cur = C[ci]; cur.i0 = cur.i1 = T.n;
    const O = orders(x, f.merge && !x.rough), h = H.slice(-f.avg), lim = h.length >= LEAST ? h.reduce((a, b) => a + b, 0) / h.length : null; if (lim !== null) th[x.d] = lim; if (!x.rough) { const q = nth(O, f.top); if (q !== null) H.push(q); }
    for (const o of O) { all++; if (!m) { const time = at(x.d, Math.floor(o.t / 60 / tf) * tf); while (C[ci].time < time) { C[ci].i1 = T.n; ci++; C[ci].i0 = C[ci].i1 = T.n; } cur = C[ci]; } const q = qty ? o.v : o.w; if (x.rough && !open) continue; if (f.auto ? lim === null || o.w < lim : q < f.lo || (f.hi > 0 && q > f.hi)) continue; if (o.s > 0) cur.buy += q; else if (o.s < 0) cur.sell += q; else cur.neu += q; T.add(ci, o.p * kk, o.s, q, o.t, o.v, o.w, !!x.rough); cur.i1 = T.n; }
  };
  if (!daily) for (const x of X) { if (x.t.length) eat(x, null); }
  else { const L: Day[] = [...days, ...X.filter((x) => x.t.length && !days.some((y) => y.d === x.d)).map((x): Day => ({ d: x.d, o: x.p[0], h: x.p.reduce((a, b) => Math.max(a, b)), l: x.p.reduce((a, b) => Math.min(a, b)), c: x.p[x.p.length - 1], vol: null, val: null, rv: null, rw: null }))].sort((a, b) => (a.d < b.d ? -1 : 1));
    for (const y of L) { const x = by.get(y.d), c = { ...blank(y.d, at(y.d, 0), y.o), o: y.o, h: y.h, l: y.l, c: y.c, tape: !!x?.t.length, real: qty ? y.rv : y.rw }; C.push(c); if (x?.t.length) eat(x, c); else if (open) c.total = (qty ? y.vol : y.val) ?? 0; } }
  for (const c of C) { if (c.tape) c.total = c.buy + c.sell + c.neu; cum += c.buy - c.sell; c.cum = cum; }
  return { C, T, all, kept: T.n, th };
}
export const delta = (c: Candle) => c.buy - c.sell;
/** مقایسه رنگ کندل با حجمش. div: کندل سبز با دلتای منفی یا قرمز با دلتای مثبت؛ conv: هم‌جهت. min: کمترین سهم دلتا از حجم */
export function mark(c: Candle, min: number): "div" | "conv" | null { const d = delta(c), b = Math.sign(c.c - c.o); if (!c.tape || !b || !d || !c.total || Math.abs(d) / c.total < min) return null; return Math.sign(d) === b ? "conv" : "div"; }
export type Profile = { lo: number; step: number; buy: number[]; sell: number[]; neu: number[]; poc: number; va: [number, number]; max: number };
/** حجم در هر قیمت برای کندل‌های a تا b. va: کوچک‌ترین بازه دور پرحجم‌ترین قیمت که ۷۰٪ حجم را دارد */
export function profile(F: Flow, a: number, b: number, rows = 44): Profile | null {
  const K = F.C.slice(Math.max(0, a), b + 1).filter((c) => c.tape); if (!K.length) return null; let lo = Infinity, hi = 0; for (const c of K) { lo = Math.min(lo, c.l); hi = Math.max(hi, c.h); } const step = (hi - lo) / rows || 1, z = () => new Array<number>(rows).fill(0), buy = z(), sell = z(), neu = z();
  for (const c of K) for (let i = c.i0; i < c.i1; i++) { const r = Math.max(0, Math.min(rows - 1, Math.floor((F.T.p[i] - lo) / step))), s = F.T.s[i]; (s > 0 ? buy : s < 0 ? sell : neu)[r] += F.T.q[i]; }
  const S = buy.map((x, i) => x + sell[i] + neu[i]), sum = S.reduce((x, y) => x + y, 0); if (!sum) return null; let poc = 0; S.forEach((x, i) => { if (x > S[poc]) poc = i; }); let u = poc, d = poc, got = S[poc]; while (got < 0.7 * sum && (d > 0 || u < rows - 1)) { const up = u < rows - 1 ? S[u + 1] : -1, dn = d > 0 ? S[d - 1] : -1; if (up >= dn) got += S[++u]; else got += S[--d]; }
  return { lo, step, buy, sell, neu, poc: lo + (poc + 0.5) * step, va: [lo + d * step, lo + (u + 1) * step], max: S[poc] };
}
/** معامله‌های درشت: بالاتر از آستانه همان جلسه، بدون پیش‌گشایش و صف؛ از هر کندل دست‌بالا per تای بزرگ‌تر. x: چند برابر آستانه */
export function bigs(F: Flow, a: number, b: number, per: number): (Tick & { x: number })[] { const out: (Tick & { x: number })[] = []; for (let c = Math.max(0, a); c <= Math.min(b, F.C.length - 1); c++) { const h = F.th[F.C[c].day]; if (!h) continue; const L: number[] = []; for (let i = F.C[c].i0; i < F.C[c].i1; i++) { if (F.T.r[i] || !F.T.s[i] || F.T.w[i] < h) continue; if (L.length < per || F.T.w[i] > F.T.w[L[L.length - 1]]) { let j = L.length; while (j > 0 && F.T.w[L[j - 1]] < F.T.w[i]) j--; L.splice(j, 0, i); if (L.length > per) L.pop(); } } for (const i of L) out.push({ ...F.T.at(i), x: F.T.w[i] / h }); } return out; }
/** آزمایش تاریخچه صف: هر معامله با بهترین خرید و فروشِ پیش از همان ثانیه مقایسه می‌شود. Q: [ثانیه، بهترین خرید، بهترین فروش] به ترتیب زمان */
export function byQuote(x: Tape, Q: [number, number, number][]): { n: number; bid: number; ask: number; mid: number; none: number; same: number; both: number } {
  const S = sides(x), r = { n: x.t.length, bid: 0, ask: 0, mid: 0, none: 0, same: 0, both: 0 }; let j = -1; for (let i = 0; i < x.t.length; i++) { while (j + 1 < Q.length && Q[j + 1][0] < x.t[i]) j++; const q = Q[j]; if (!q || !(q[1] > 0) || !(q[2] > 0)) { r.none++; continue; } const s = x.p[i] >= q[2] ? 1 : x.p[i] <= q[1] ? -1 : 0; if (s > 0) r.ask++; else if (s < 0) r.bid++; else r.mid++; if (s && S[i]) { r.both++; if (s === S[i]) r.same++; } } return r;
}
