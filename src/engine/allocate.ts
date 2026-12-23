// تخصیص پویا بین طلا، سهام و درآمد ثابت.
// قاعده از پیش ثابت است (بهینه‌سازی روی گذشته نشده): روند چندافقی نسبت به درآمد ثابت × تعدیل نوسان × ترکیب پایه نیمرخ.
// مبنای مقایسه، سبد ثابتی با «همان میانگین نسبت‌ها»ست؛ پس فقط ارزش زمان‌بندی سنجیده می‌شود، نه بالا رفتن خود بازار.
import { Num, Series, clip, logRet, mean, median, ok, quantile, std, sum } from "./math";
import type { Funds, Gold } from "./funds";
import type { Stocks } from "./stocks";

/** brd: بازده هم‌وزن منهای کل (پهنای بازار) */
export type Assets = { d: string[]; gold: number[]; eq: number[]; fix: number[]; brd?: number[] };
export type Profile = "conservative" | "balanced" | "aggressive";
export const BASE: Record<Profile, { gold: number; eq: number }> = { conservative: { gold: 0.3, eq: 0.15 }, balanced: { gold: 0.35, eq: 0.4 }, aggressive: { gold: 0.35, eq: 0.6 } };
export const COST = { gold: 0.002, eq: 0.006, fix: 0.001 }, CAP = 0.65;
export type Rule = { L: number[]; slope: number; band: number };
export const RULE: Rule = { L: [21, 63, 126, 252], slope: 0.9, band: 0.05 };
const DAY = 245, WARM = 270;

const byDate = (h: Series) => { const r = logRet(h.v), m = new Map<string, number>(); r.forEach((x, i) => { if (ok(x)) m.set(h.d[i], x); }); return m; };
export function assets(gold: Series[], idx: Series[], fixed: Series[]): Assets {
  const G = gold.map(byDate), E = idx.map(byDate), F = fixed.map(byDate), all = [...new Set([...G, ...E].flatMap((m) => [...m.keys()]))].sort(), pick = (M: Map<string, number>[], d: string) => M.map((m) => m.get(d)).filter(ok);
  // عامل طلا: میانه بازده روزانه صندوق‌ها ⇒ خطا یا رویداد یک صندوق وارد نمی‌شود
  const d0 = [G, E, F].map((M) => all.find((d) => pick(M, d).length >= Math.min(2, M.length))), start = d0.some((x) => !x) ? "9" : (d0 as string[]).sort().pop()!, out: Assets & { brd: number[] } = { d: [], gold: [], eq: [], fix: [], brd: [] }, q: number[] = [];
  for (const d of all) { if (d < start) continue; const g = pick(G, d), e = pick(E, d), f = pick(F, d); if (f.length) { q.push(clip(median(f)!, -0.002, 0.005)); if (q.length > 40) q.shift(); } out.d.push(d); out.gold.push(g.length ? median(g)! : 0); out.eq.push(e.length ? mean(e)! : 0); out.brd.push(e.length > 1 ? e[1] - e[0] : 0); out.fix.push(q.length ? mean(q)! : 0); }
  return out;
}
type Pre = { cg: number[]; ce: number[]; cf: number[]; vg: number[]; ve: number[]; mg: number[]; me: number[] };
/** جمع تجمعی و نوسان؛ مقدار هر روز فقط از همان روز و قبل */
function prep(a: Assets): Pre {
  const cum = (x: number[]) => { let s = 0; return x.map((y) => (s += y)); }, vol = (x: number[]) => { let v = x.slice(0, 40).reduce((s, y) => s + y * y, 0) / 40 || 1e-6; return x.map((y, i) => { if (i >= 40) v = 0.97 * v + 0.03 * y * y; return Math.sqrt(v); }); }, avg = (x: number[]) => { let s = 0; return x.map((y, i) => (s += y) / (i + 1)); };
  const vg = vol(a.gold), ve = vol(a.eq); return { cg: cum(a.gold), ce: cum(a.eq), cf: cum(a.fix), vg, ve, mg: avg(vg), me: avg(ve) };
}
const ret = (c: number[], t: number, L: number) => c[t] - (t - L >= 0 ? c[t - L] : 0);
export function score(c: number[], cf: number[], v: number[], t: number, L: number[]) { return mean(L.map((l) => clip((ret(c, t, l) - ret(cf, t, l)) / (v[t] * Math.sqrt(l)), -2, 2) / 2))!; }
export type W = { gold: number; eq: number; fix: number };
function target(p: Pre, t: number, prof: Profile, r: Rule): W {
  const one = (b: number, c: number[], v: number[], m: number[]) => Math.min(CAP, b * clip(0.6 + r.slope * score(c, p.cf, v, t, r.L), 0, 1.4) * clip(m[t] / v[t], 0.5, 1.25)); let g = one(BASE[prof].gold, p.cg, p.vg, p.mg), e = one(BASE[prof].eq, p.ce, p.ve, p.me); const s = g + e; if (s > 1) { g /= s; e /= s; } return { gold: g, eq: e, fix: 1 - g - e };
}
const dist = (a: W, b: W) => (Math.abs(a.gold - b.gold) + Math.abs(a.eq - b.eq) + Math.abs(a.fix - b.fix)) / 2;
/** تصمیم با پایانی t، اجرا با پایانی t+1، سهم از بازده از t+2 */
export function walk(a: Assets, _p: Pre | null, want: (t: number) => W | null, band: number, every: number, from = WARM) {
  let w: W | null = null, pend: W | null = null; const R: number[] = [], D: string[] = [], H: W[] = []; let trades = 0;
  for (let t = from; t < a.d.length; t++) {
    let r = 0; if (w) { const g: number = w.gold * Math.exp(a.gold[t]), e: number = w.eq * Math.exp(a.eq[t]), f: number = w.fix * Math.exp(a.fix[t]), s: number = g + e + f; r = s - 1; w = { gold: g / s, eq: e / s, fix: f / s }; }
    if (pend) { if (w) { r -= Math.abs(pend.gold - w.gold) * COST.gold + Math.abs(pend.eq - w.eq) * COST.eq + Math.abs(pend.fix - w.fix) * COST.fix; trades++; } w = pend; pend = null; if (!R.length && !D.length) { D.push(a.d[t]); R.push(0); H.push(w); continue; } }
    if (w && D.length) { D.push(a.d[t]); R.push(r); H.push(w); }
    if ((t - from) % every === 0) { const x = want(t); if (x && (!w || dist(x, w) > band)) pend = x; }
  }
  return { D, R, H, trades };
}
const perf = (R: number[], F: number[]) => { let v = 1, m = 1, dd = 0; for (const r of R) { v *= 1 + r; m = Math.max(m, v); dd = Math.min(dd, v / m - 1); } const ex = R.map((r, i) => r - F[i]), sd = std(ex) ?? 0; return { annual: v ** (DAY / R.length) - 1, vol: (std(R) ?? 0) * Math.sqrt(DAY), sharpe: sd ? (mean(ex)! / sd) * Math.sqrt(DAY) : 0, dd }; };
export type Perf = ReturnType<typeof perf>;
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** بوت‌استرپ ایستای پولیتیس-رومانو روی مازاد هفتگی: احتمال اینکه این مازاد (یا بیشتر) شانسی باشد */
export function bootP(x: number[], n = 1000, block = 8) { const m = mean(x)!, c = x.map((y) => y - m), u = rng(11); let k = 0; for (let b = 0; b < n; b++) { let s = 0, i = 0; for (let j = 0; j < c.length; j++) { i = j === 0 || u() < 1 / block ? Math.floor(u() * c.length) : (i + 1) % c.length; s += c[i]; } if (s / c.length >= m) k++; } return (k + 1) / (n + 1); }

export type Test = { ready: false; reason: string } | { ready: true; from: string; to: string; strat: Perf; base: Perf; fixed: Perf; avg: W; p: number; halves: [number, number]; robust: number; variants: number; trades_year: number; status: "confirmed" | "risk" | "unproven" | "rejected"; curve: [string, number][]; base_curve: [string, number][]; years: { y: string; s: number; b: number }[] };
export function test(a: Assets, prof: Profile): Test {
  if (a.d.length < WARM + 250) return { ready: false, reason: "برای آزمون حداقل دو سال تاریخچه مشترک لازم است" };
  const p = prep(a), F0 = new Map(a.d.map((d, i) => [d, Math.exp(a.fix[i]) - 1])), run = (r: Rule) => {
    const s = walk(a, p, (t) => target(p, t, prof, r), r.band, 5), avg: W = { gold: mean(s.H.map((h) => h.gold))!, eq: mean(s.H.map((h) => h.eq))!, fix: mean(s.H.map((h) => h.fix))! }, b = walk(a, p, () => avg, 0.03, 21), F = s.D.map((d) => F0.get(d)!); return { s, b, avg, F, ps: perf(s.R, F), pb: perf(b.R, F) };
  };
  const x = run(RULE), n = Math.min(x.s.R.length, x.b.R.length), wk: number[] = []; for (let i = 0; i + 5 <= n; i += 5) wk.push(sum(x.s.R.slice(i, i + 5).map(Math.log1p)) - sum(x.b.R.slice(i, i + 5).map(Math.log1p)));
  const h = Math.floor(wk.length / 2), halves: [number, number] = [mean(wk.slice(0, h))! * 49, mean(wk.slice(h))! * 49], pv = bootP(wk); let good = 0, variants = 0;
  for (const L of [[21, 63], [21, 63, 126, 252], [63, 126, 252]]) for (const slope of [0.6, 0.9, 1.3]) for (const band of [0.03, 0.05, 0.1]) { const y = run({ L, slope, band }); variants++; if (y.ps.sharpe > y.pb.sharpe) good++; }
  const robust = good / variants, grow = (D: string[], R: number[]): [string, number][] => { let v = 1; return D.map((d, i) => [d, (v *= 1 + R[i])]); }, Y = new Map<string, [number, number]>(); x.s.D.forEach((d, i) => { const y = new Intl.DateTimeFormat("en-u-ca-persian", { year: "numeric", timeZone: "UTC" }).format(new Date(d + "T00:00:00Z")).replace(/\D/g, ""), c = Y.get(y) ?? [1, 1]; Y.set(y, [c[0] * (1 + x.s.R[i]), c[1] * (1 + (x.b.R[i] ?? 0))]); });
  const status = pv < 0.05 && Math.min(...halves) > 0 && robust >= 0.8 ? "confirmed" : x.ps.sharpe > x.pb.sharpe && x.ps.dd > x.pb.dd && robust >= 0.7 ? "risk" : x.ps.sharpe < x.pb.sharpe && x.ps.annual < x.pb.annual ? "rejected" : "unproven";
  return { ready: true, from: x.s.D[0], to: x.s.D[x.s.D.length - 1], strat: x.ps, base: x.pb, fixed: perf(x.F, x.F), avg: x.avg, p: pv, halves, robust, variants, trades_year: x.s.trades / (x.s.R.length / DAY), status, curve: grow(x.s.D, x.s.R), base_curve: grow(x.b.D, x.b.R), years: [...Y].map(([y, [s, b]]) => ({ y, s: s - 1, b: b - 1 })) };
}

// ---------- وضعیت بازار و آنچه در گذشته بعد از همین وضعیت رخ داده ----------
export type StateName = "روند صعودی" | "اصلاح در روند صعودی" | "ریزش" | "برگشت از ریزش";
function stateAt(c: number[], v: number[], t: number): StateName {
  let ma = 0, hi = -Infinity; for (let i = t - 99; i <= t; i++) ma += c[i] / 100; for (let i = t - 59; i <= t; i++) hi = Math.max(hi, c[i]); const dd = c[t] - hi, sg = v[t] * Math.sqrt(20), up = c[t] > ma;
  return up ? (dd <= -0.9 * sg ? "اصلاح در روند صعودی" : "روند صعودی") : c[t] - c[t - 21] > 0.5 * sg ? "برگشت از ریزش" : "ریزش";
}
export type State = { name: StateName; score: number; since: string; days: number; dd: number; r21: number; r63: number; vol: number; vol_avg: number; next: { n: number; mean: number; win: number; all: number; t: Num } | null };
function state(a: Assets, c: number[], p: Pre, v: number[], m: number[]): State {
  const T = c.length - 1, H = 20, S = c.map((_, t) => (t >= 120 ? stateAt(c, v, t) : null)), now = S[T]!; let k = T; while (k > 120 && S[k - 1] === now) k--; const x: number[] = [], all: number[] = [];
  for (let t = 120; t + 1 + H <= T; t++) { const f = c[t + 1 + H] - c[t + 1] - (p.cf[t + 1 + H] - p.cf[t + 1]); all.push(f); if (S[t] === now) x.push(f); }
  const n = Math.floor(x.length / H), sd = std(x); return { name: now, score: score(c, p.cf, v, T, RULE.L), since: a.d[k], days: T - k + 1, dd: Math.exp(c[T] - Math.max(...c.slice(-60))) - 1, r21: Math.exp(ret(c, T, 21)) - 1, r63: Math.exp(ret(c, T, 63)) - 1, vol: v[T] * Math.sqrt(DAY), vol_avg: m[T] * Math.sqrt(DAY), next: x.length >= 40 ? { n, mean: mean(x)!, win: x.filter((y) => y > 0).length / x.length, all: mean(all)!, t: n >= 4 && sd ? (mean(x)! - mean(all)!) / (sd / Math.sqrt(n)) : null } : null };
}
/** اختیار قاعده به کارنامه‌اش بسته است: ردشده ⇒ فقط نسبت عادی؛ نامطمئن ⇒ نصف انحراف؛ تأییدشده ⇒ کامل */
export const TRUST: Record<string, number> = { confirmed: 1, risk: 0.75, unproven: 0.5, rejected: 0 };
export function trusted(d: Decision, t: Test): Decision & { trust: number; raw: W } { const k = t.ready ? TRUST[t.status] : 0.5, r5 = (x: number) => Math.round(x * 20) / 20, g = r5(d.base.gold + k * (d.target.gold - d.base.gold)), e = r5(d.base.eq + k * (d.target.eq - d.base.eq)); return { ...d, raw: d.target, trust: k, target: { gold: g, eq: e, fix: Math.max(0, Math.round((1 - g - e) * 100) / 100) } }; }
export type Decision = { asof: string; profile: Profile; base: W; target: W; gold: State; eq: State; corr: number; rf: number; rs: number };
export function decide(a: Assets, prof: Profile): Decision {
  if (a.d.length < WARM) throw new Error("تاریخچه کافی برای تشخیص وضعیت نرسید؛ تازه‌سازی کن."); const p = prep(a), T = a.d.length - 1, g = a.gold.slice(-63), e = a.eq.slice(-63), mg = mean(g)!, me = mean(e)!, r5 = (x: number) => Math.round(x * 20) / 20, t = target(p, T, prof, RULE), G = r5(t.gold), E = r5(t.eq);
  return { asof: a.d[T], profile: prof, base: { ...BASE[prof], fix: 1 - BASE[prof].gold - BASE[prof].eq }, target: { gold: G, eq: E, fix: Math.max(0, Math.round((1 - G - E) * 100) / 100) }, gold: state(a, p.cg, p, p.vg, p.mg), eq: state(a, p.ce, p, p.ve, p.me), corr: sum(g.map((x, i) => (x - mg) * (e[i] - me))) / Math.sqrt(sum(g.map((x) => (x - mg) ** 2)) * sum(e.map((x) => (x - me) ** 2))) || 0, rf: Math.exp(mean(a.fix.slice(-21))! * DAY) - 1, rs: ret(p.ce, T, 63) - ret(p.cg, T, 63) };
}

// ---------- دستور جابه‌جایی ----------
export type Held = { symbol: string; cls: "gold" | "eq" | "fix"; units: number; price: number; value: number };
export type Order = { side: "sell" | "buy"; symbol: string; cls: "gold" | "eq" | "fix"; units: number; price: number; value: number; why: string };
export type Move = { total: number; now: W; target: W; orders: Order[]; cost: number; drift: number; needed: boolean };
export function moves(target: W, held: Held[], cash: number, g: Gold, s: Stocks, f: Funds, band = RULE.band, pref: { gold?: Map<string, number>; eq?: Map<string, number>; fund?: string } = {}): Move {
  const total = sum(held.map((h) => h.value)) + cash, C = ["gold", "eq", "fix"] as const, val = (c: string) => sum(held.filter((h) => h.cls === c).map((h) => h.value)), now: W = { gold: val("gold") / total || 0, eq: val("eq") / total || 0, fix: (val("fix") + cash) / total || 0 }, drift = dist(now, target), orders: Order[] = [], fee = { gold: COST.gold, eq: COST.eq, fix: COST.fix };
  if (!(total > 0) || drift <= band) return { total, now, target, orders, cost: 0, drift, needed: false };
  const G = new Map(g.rows.map((r) => [r.symbol, r])), S = new Map(s.rows.map((r) => [r.symbol, r])), bad: Record<string, number> = { "پرهیز": 0, "خنثی": 1, "زیر نظر": 2, "قابل خرید": 3 }; let free = cash;
  for (const c of C) {
    let need = (now[c] - target[c]) * total - (c === "fix" ? cash : 0); if (need < 0.01 * total) continue;
    const L = held.filter((h) => h.cls === c).sort((a, b) => (c === "gold" ? (G.get(b.symbol)?.rel ?? 0) - (G.get(a.symbol)?.rel ?? 0) : c === "eq" ? (bad[S.get(a.symbol)?.state ?? ""] ?? 1) - (bad[S.get(b.symbol)?.state ?? ""] ?? 1) : b.value - a.value));
    for (const h of L) { if (need <= 0) break; const u = Math.min(h.units, Math.ceil(need / h.price)), v = u * h.price; need -= v; free += v * (1 - fee[c]); const r = G.get(h.symbol)?.rel, st = S.get(h.symbol)?.state; orders.push({ side: "sell", symbol: h.symbol, cls: c, units: u, price: h.price, value: v, why: c === "gold" ? (r != null && r > 0 ? `گران‌ترین صندوق طلای تو نسبت به عادتش (${(r * 100).toFixed(2)}%)` : "کم کردن طلا") : c === "eq" ? (st ? `وضعیت در غربال: ${st}` : "کم کردن سهام") : "آزاد کردن پول" }); }
  }
  const want = C.map((c) => ({ c, v: Math.max(0, (target[c] - now[c]) * total + (c === "fix" ? cash : 0)) })).filter((x) => x.v > 0.01 * total), W_ = sum(want.map((x) => x.v)), k = W_ > 0 ? Math.min(1, free / (W_ * 1.006)) : 0;
  const buy = (c: "gold" | "eq" | "fix", symbol: string, price: number, v: number, why: string) => { const u = Math.floor(v / price); if (u > 0) orders.push({ side: "buy", symbol, cls: c, units: u, price, value: u * price, why }); };
  for (const { c, v: v0 } of want) {
    const v = v0 * k;
    if (c === "gold") { const A = g.rows.filter((r) => r.liquid && r.rel !== null), P = pref.gold, L = (P ? [...A].sort((a, b) => (P.get(b.symbol) ?? 0) - (P.get(a.symbol) ?? 0)) : A).slice(0, 2); for (const r of L) buy(c, r.symbol, r.ask ?? r.price, v / L.length, P ? `انتخاب لیگ صندوق‌ها (${((P.get(r.symbol) ?? 0) * 100).toFixed(0)}% رأی)` : `ارزان‌ترین‌های نسبی (${(r.rel! * 100).toFixed(2)}%)`); }
    if (c === "fix") { const r = f.rows.filter((x) => x.cls === "fixed" && x.liq > 0 && x.annual_63 !== null && (x.vol ?? 1) < 0.08 && x.bubble < 0.01).sort((a, b) => b.annual_63! - a.annual_63!)[0]; if (r) buy(c, r.symbol, r.ask ?? r.price, v, `بازده سالانه‌شده سه‌ماهه ${(r.annual_63! * 100).toFixed(0)}%`); }
    if (c === "eq") { const own = new Set(held.map((h) => h.symbol)), P = pref.eq, L = s.rows.filter((r) => (P ? (P.get(r.symbol) ?? 0) > 0 && r.state !== "پرهیز" && !r.queue : r.state === "قابل خرید") && !own.has(r.symbol)).sort((a, b) => (P ? (P.get(b.symbol) ?? 0) - (P.get(a.symbol) ?? 0) : 0)).slice(0, 4), cap = 0.12 * total; let left = v; for (const r of L) { const x = Math.min(v / Math.max(L.length, 3), cap); left -= x; buy(c, r.symbol, r.plan.entry, x, P ? `انتخاب لیگ سهام (${((P.get(r.symbol) ?? 0) * 100).toFixed(0)}% رأی)` : r.blocks.filter((b) => b.v === 1).map((b) => b.name).join(" و ") + " مثبت"); } const e = f.rows.filter((x) => ["equity", "index", "sector"].includes(x.cls) && x.liq > 0 && x.vol).sort((a, b) => Number(b.symbol === pref.fund) - Number(a.symbol === pref.fund) || a.bubble - b.bubble)[0]; if (e && left > 0.02 * total) buy(c, e.symbol, e.ask ?? e.price, left, e.symbol === pref.fund ? "انتخاب اول لیگ صندوق‌های سهامی و بخشی" : "بقیه سهم سهام از راه صندوق سهامی با کمترین حباب"); }
  }
  return { total, now, target, orders, cost: sum(orders.map((o) => o.value * fee[o.cls])), drift, needed: orders.length > 0 };
}
export const toMix = (w: W, eqScore: number, prof: Profile): Record<string, number> => { const lev = prof === "aggressive" && eqScore > 0.4 ? 0.2 : 0; return { fixed: Math.round(w.fix * 100), gold: Math.round(w.gold * 100), stock: Math.round(w.eq * (0.75 - lev) * 100), fund: Math.round(w.eq * 25), leveraged: Math.round(w.eq * lev * 100) }; };
export const q05 = (x: number[]) => quantile(x, 0.05);
