// سبدساز (برگردان desk_portfolio.py)
import { Num, Series, clip, cov, ffill, mean, ok, panel, pctChange, quantile, rollSum, sum } from "./math";
import { FEES, LEVERAGED, GOLD, band, locked, optionMargin } from "./rules";
import { Put, putsFor, reprice } from "./options";
import type { Funds, Gold } from "./funds";
import type { Stocks } from "./stocks";
import type { Opt } from "./types";
export type Cls = "fixed" | "gold" | "stock" | "fund" | "leveraged";
export const CLS: Record<Cls, string> = { fixed: "درآمد ثابت", gold: "صندوق طلا", stock: "سهام", fund: "صندوق سهامی و بخشی", leveraged: "صندوق اهرمی" };
const N: Record<Cls, number> = { fixed: 2, gold: 3, stock: 6, fund: 2, leveraged: 1 }, KEYS = Object.keys(CLS) as Cls[]; export const CAP_STOCK = 0.12;
type Shock = number | "lock3";
const SC: [string, Shock, number, number][] = [["سه روز صف فروش سهام", "lock3", 0, 5], ["ریزش ۲۰٪ سهام", -0.2, 0, 15], ["افت ۱۵٪ طلا", 0, -0.15, 15], ["ریزش هم‌زمان: سهام −۲۰٪، طلا −۱۰٪", -0.2, -0.1, 15], ["توقف ۳۰ روزه و بازگشایی −۱۵٪", -0.15, -0.05, 30], ["رشد ۱۵٪ سهام و ۱۰٪ طلا", 0.15, 0.1, 15]];
export type Item = { symbol: string; name: string; cls: Cls; cls_fa: string; price: number; vol: Num; why: string; target: number; units: number; value: number; fee: number; weight: number; beta: Num; cover?: number; risk_share?: Num };
export type Leg = { kind: "call" | "put"; side: 1 | -1; symbol: string; underlying: string; strike: number; days_left: number; contracts: number; size: number; price: number; iv: Num; spot: number; for: string };
export type Mode = "none" | "put" | "collar" | "floor";
export type Args = { capital: number; mix: Record<string, number>; insurance: Mode; max_cost: number; floor: number; floor_days: number };

export function invVol(items: { vol: Num; target: number }[], total: number, cap: number) {
  const v = items.map((x) => 1 / Math.max(x.vol || 0.4, 0.02)), S = sum(v); let w = v.map((x) => (x / S) * total);
  for (let i = 0; i < 8; i++) { const over = w.map((x) => x > cap + 1e-12); if (!over.some(Boolean) || over.every(Boolean)) break; const extra = sum(w.map((x, j) => (over[j] ? x - cap : 0))), rest = sum(w.map((x, j) => (over[j] ? 0 : x))); w = w.map((x, j) => (over[j] ? cap : x + (extra * x) / rest)); }
  items.forEach((x, i) => { x.target = Math.min(w[i], cap); });
}
type Cand = { symbol: string; name: string; price: number; ask: Num; vol: Num; why: string };
function pick(st: Stocks, gd: Gold, fn: Funds, m: Record<Cls, number>): [Item[], string[]] {
  const out: Item[] = [], notes: string[] = [], F = fn.rows.filter((x) => x.value > 0);
  const add = (cls: Cls, c: Cand[], cap: number) => {
    if (!m[cls]) return; const rows = c.slice(0, N[cls]);
    if (!rows.length) { notes.push(`برای «${CLS[cls]}» گزینه مناسبی نبود؛ سهمش به درآمد ثابت رفت.`); m.fixed += m[cls]; return; }
    const it: Item[] = rows.map((r) => ({ symbol: r.symbol, name: r.name, cls, cls_fa: CLS[cls], price: r.ask ?? r.price, vol: r.vol, why: r.why, target: 0, units: 0, value: 0, fee: 0, weight: 0, beta: null })); invVol(it, m[cls], cap);
    const short = m[cls] - sum(it.map((x) => x.target)); if (short > 1e-6) { m.fixed += short; notes.push(`به‌خاطر سقف هر دارایی، ${(short * 100).toFixed(0)}% از «${CLS[cls]}» به درآمد ثابت رفت.`); }
    out.push(...it);
  };
  add("gold", gd.rows.filter((r) => r.liquid && r.rel !== null).sort((a, b) => a.rel! - b.rel!).map((r) => ({ ...r, why: r.why.join("؛ ") })), 1);
  const sec: Record<string, number> = {}, S: Cand[] = [];
  for (const r of st.rows) if (r.state === "قابل خرید" && (sec[r.sector] ?? 0) < 2) { sec[r.sector] = (sec[r.sector] ?? 0) + 1; S.push({ symbol: r.symbol, name: r.name, price: r.last, ask: r.tape.ask, vol: r.t.vol, why: r.blocks.filter((b) => b.v === 1).map((b) => b.why).join("؛ ") }); }
  add("stock", S, CAP_STOCK);
  const p = (x: number, d = 0) => `${x > 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;
  add("fund", F.filter((r) => ["equity", "sector", "index"].includes(r.cls) && r.vol).sort((a, b) => a.bubble - 0.02 * (a.r63 ?? 0) - (b.bubble - 0.02 * (b.r63 ?? 0))).map((r) => ({ ...r, why: `${r.cls_fa}؛ حباب ${p(r.bubble, 1)}، سه‌ماهه ${p(r.r63 ?? 0)}` })), 1);
  add("leveraged", F.filter((r) => r.cls === "leveraged" && r.vol).sort((a, b) => a.bubble - b.bubble).map((r) => ({ ...r, why: `حباب ${p(r.bubble, 1)}؛ نوسان بالا` })), 1);
  const fx = F.filter((r) => r.cls === "fixed" && r.annual_63 !== null && (r.vol ?? 1) < 0.08 && r.bubble < 0.01).sort((a, b) => b.annual_63! - a.annual_63!).map((r) => ({ ...r, why: `بازده سالانه‌شده سه‌ماهه ${(r.annual_63! * 100).toFixed(0)}%` }));
  if (m.fixed && !fx.length) notes.push("صندوق درآمد ثابتِ دارای داده کافی پیدا نشد؛ این سهم به‌صورت نقد مانده است."); else add("fixed", fx, 1);
  return [out, notes];
}
function hedge(opts: Opt[], items: Item[], beta: Record<string, number>, collar: boolean, budget: number): [Leg[], string[]] {
  const legs: Leg[] = [], notes: string[] = [], lev = ["اهرم", "توان", "کاریس"].find((u) => opts.some((o) => o.underlying === u)); let spent = 0, rest = 0;
  const leg = (x: Put, n: number, who: string): Leg => ({ kind: "put", side: 1, symbol: x.put, underlying: x.underlying, strike: x.strike, days_left: x.days_left, contracts: n, size: x.size, price: x.ask, iv: x.iv, spot: x.spot, for: who });
  for (const it of items) {
    if (!["stock", "gold", "leveraged"].includes(it.cls) || !it.units) continue;
    const x = putsFor(opts, it.symbol).filter((p) => p.traded && (!collar || p.collar))[0];
    if (!x) { if (it.cls === "stock") { rest += (beta[it.symbol] ?? 0) * it.value; it.cover = 0; } continue; }
    let n = Math.floor(it.units / x.size); const cap = collar ? x.collar!.capacity : x.capacity; if (cap !== null) n = Math.min(n, cap);
    const cost = (collar ? x.collar!.net_cost : x.ask * (1 + FEES.stock.oBuy)) * x.size; if (cost > 0) n = Math.min(n, Math.floor(Math.max(0, budget - spent) / cost));
    if (n < 1) { it.cover = 0; continue; }
    spent += cost * n; it.cover = (n * x.size) / it.units; legs.push(leg(x, n, it.symbol));
    if (collar) legs.push({ ...leg(x, n, it.symbol), kind: "call", side: -1, symbol: x.collar!.call, strike: x.collar!.call_strike, price: x.collar!.call_bid });
  }
  if (rest > 0 && lev) {
    const x = putsFor(opts, lev).filter((p) => p.traded)[0];
    if (x) { let n = Math.floor(rest / ((beta[lev] || 1.8) * x.spot * x.size)); if (x.capacity !== null) n = Math.min(n, x.capacity); const u = x.ask * (1 + FEES.etf.oBuy) * x.size; n = Math.min(n, Math.floor(Math.max(0, budget - spent) / u));
      if (n >= 1) { legs.push(leg(x, n, "بقیه سهام (غیرمستقیم)")); notes.push(`سهم‌های بدون آپشن با پوت ${lev} به نسبت بتا پوشش گرفتند؛ این پوشش دقیق نیست و اگر سهم جدا از بازار بیفتد کمک نمی‌کند.`); } }
  } else if (rest > 0) notes.push("برای بخشی از سهام نه پوت خودش پیدا شد نه پوت صندوق اهرمی؛ آن بخش بیمه نشده است.");
  return [legs, notes];
}
const shock = (cls: Cls, b: number, m: Shock, g: number, bd: number) => (m === "lock3" ? (["stock", "fund", "leveraged"].includes(cls) ? locked(1, bd, 3) - 1 : 0) : cls === "gold" ? g : cls === "fixed" ? 0 : Math.max(-0.95, b * m));
export function scenarios(items: Pick<Item, "symbol" | "cls" | "value">[], legs: Leg[], cash: number, beta: Record<string, number>, rf: number) {
  const total = sum(items.map((x) => x.value)) + cash + sum(legs.map((l) => l.side * l.price * l.contracts * l.size)), of = new Map(items.map((x) => [x.symbol, x.cls]));
  return SC.map(([name, m, g, days]) => {
    let pnl = 0, opt = 0, margin = 0;
    for (const x of items) pnl += x.value * (x.cls === "fixed" ? (1 + rf) ** (days / 365) - 1 : shock(x.cls, beta[x.symbol] ?? 1, m, g, band(x.cls === "leveraged" ? "lev" : "stock")));
    for (const l of legs) {
      const c: Cls = of.get(l.underlying) ?? (GOLD.has(l.underlying) ? "gold" : LEVERAGED.has(l.underlying) ? "leveraged" : "stock"), s = l.spot * (1 + shock(c, beta[l.underlying] ?? (c === "leveraged" ? 1.8 : 1), m, g, band(c === "leveraged" ? "lev" : "stock")));
      opt += l.side * (reprice(l.kind, s, l.strike, l.days_left - days, rf, l.iv) - l.price) * l.contracts * l.size; if (l.side < 0 && l.for !== l.underlying) margin += optionMargin(l.kind, s, l.strike, l.size) * l.contracts;
    }
    return { name, pnl: pnl + opt, pct: total ? (pnl + opt) / total : 0, uninsured_pct: 0, margin };
  });
}
export function betas(series: Record<string, Series>, idx: Series): Record<string, number> {
  const iw = new Map(rollSum(pctChange(idx.v), 5).map((x, i) => [idx.d[i], x])), out: Record<string, number> = {};
  for (const [s, h] of Object.entries(series)) {
    const r = rollSum(pctChange(h.v).slice(-250), 5), d = h.d.slice(-250), a: number[] = [], b: number[] = []; r.forEach((x, i) => { const y = iw.get(d[i]); if (ok(x) && ok(y)) { a.push(x); b.push(y); } });
    const v = a.length > 60 ? cov(b, b) : 0; if (v > 0) out[s] = clip(cov(a, b) / v, -0.5, 3.5);
  }
  return out;
}
function riskOf(items: Item[], series: Record<string, Series>, capital: number) {
  const have = items.filter((x) => series[x.symbol]); if (!have.length) return null;
  const P = panel(Object.fromEntries(have.map((x) => [x.symbol, series[x.symbol]]))), C = have.map((x) => ffill(P.cols[x.symbol]).slice(-250)), keep = C[0].map((_, t) => C.every((c) => ok(c[t]))), D = C.map((c) => c.filter((_, t) => keep[t]) as number[]); if (D[0].length < 60) return null;
  const R = D.map((c) => rollSum(pctChange(c).slice(1), 5).slice(4) as number[]), w = have.map((x) => x.value / capital), M = R.map((a) => R.map((b) => cov(a, b) * 49)), Mw = M.map((r) => sum(r.map((x, j) => x * w[j]))), va = sum(w.map((x, i) => x * Mw[i])), vol = Math.sqrt(va);
  have.forEach((x, i) => { x.risk_share = va > 0 ? (w[i] * Mw[i]) / va : null; });
  const pr = R[0].map((_, t) => sum(R.map((r, i) => r[t] * w[i]))), q = quantile(pr, 0.05)!; return { vol, week_var95: -q, week_cvar95: -mean(pr.filter((x) => x <= q))! };
}
export function build(a: Args, st: Stocks, gd: Gold, fn: Funds, opts: Opt[] | null, series: Record<string, Series>, idx: Series, fallbackRf: number) {
  const tot = sum(KEYS.map((k) => Math.max(0, a.mix[k] || 0))); if (!(tot > 0)) throw new Error("ترکیب طبقه‌ها نامعتبر است");
  if (!(a.capital >= 1e7)) throw new Error("سرمایه را به ریال وارد کن (حداقل ۱۰ میلیون ریال)");
  let m = Object.fromEntries(KEYS.map((k) => [k, Math.max(0, a.mix[k] || 0) / tot])) as Record<Cls, number>; const rf = fn.market_rf ?? fallbackRf, notes: string[] = [];
  if (a.insurance === "floor") {
    const need = Math.min((a.capital * a.floor) / (1 + rf) ** (a.floor_days / 365), a.capital), risky = 1 - m.fixed, k = risky > 0 ? Math.min(1, (a.capital - need) / a.capital / risky) : 0;
    m = Object.fromEntries(KEYS.map((c) => [c, c === "fixed" ? 0 : m[c] * k])) as Record<Cls, number>; m.fixed = 1 - sum(KEYS.map((c) => (c === "fixed" ? 0 : m[c])));
    notes.push(`برای حفظ ${(a.floor * 100).toFixed(0)}% سرمایه در ${a.floor_days} روز با نرخ ${(rf * 100).toFixed(0)}%، سهم دارایی پرریسک حداکثر ${(((a.capital - need) / a.capital) * 100).toFixed(0)}% شد. این حفظ به شرط محقق شدن نرخ درآمد ثابت است، نه تضمین.`);
  }
  const ins = a.insurance === "put" || a.insurance === "collar", [all, nt] = pick(st, gd, fn, m); notes.push(...nt); const budget = a.capital * (1 - (ins ? a.max_cost : 0)), fee = (x: Item) => FEES[x.cls === "stock" ? "stock" : "etf"].buy;
  const set = (x: Item, u: number) => { x.units = u; x.value = u * x.price; x.fee = x.value * fee(x); };
  for (const x of all) set(x, Math.floor((budget * x.target) / (x.price * (1 + fee(x))))); const items = all.filter((x) => x.units > 0);
  const beta = betas(series, idx); let legs: Leg[] = [];
  if (ins) { if (opts?.length) { const [l, n] = hedge(opts, items, beta, a.insurance === "collar", a.max_cost * a.capital); legs = l; notes.push(...n); } else notes.push("زنجیره آپشن نرسید؛ بیمه ساخته نشد."); if (!legs.length) notes.push("هیچ قرارداد بیمه‌ای با معامله امروز و بودجه تعیین‌شده پیدا نشد؛ سبد عملاً بدون بیمه است."); }
  const premium = sum(legs.map((l) => l.side * l.price * l.contracts * l.size * (1 + l.side * 0.001))), left = () => a.capital - sum(items.map((x) => x.value + x.fee)) - premium; let cash = left();
  const fx = items.find((x) => x.cls === "fixed"); if (fx && cash > 0) { set(fx, fx.units + Math.floor(cash / (fx.price * (1 + fee(fx))))); cash = left(); }
  for (const x of items) { x.weight = x.value / a.capital; x.beta = beta[x.symbol] ?? null; }
  const risk = riskOf(items, series, a.capital), sc = scenarios(items, legs, cash, beta, rf), base = scenarios(items, [], cash + premium, beta, rf); sc.forEach((s, i) => { s.uninsured_pct = base[i].pct; });
  return { items, legs, cash, capital: a.capital, premium, premium_pct: premium / a.capital, insurance: a.insurance, mix: KEYS.map((k) => ({ cls: k, name: CLS[k], weight: sum(items.filter((x) => x.cls === k).map((x) => x.weight)) })), scenarios: sc, risk, rf, rf_source: fn.market_rf ? `میانه ${fn.rf_funds} صندوق درآمد ثابت` : "فرض پیش‌فرض", notes, fees: sum(items.map((x) => x.fee)) };
}
export type Port = ReturnType<typeof build>;
