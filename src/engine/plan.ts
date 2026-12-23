// برنامه روز: دستورها با بازه قیمت، حد ضرر، هدف و مبلغ؛ خروجی خالص و قابل آزمون.
import type { Move, State } from "./allocate";
import type { Level, Sync } from "./alerts";
import type { HopMove, HopOut } from "./hop";
import { Num, Series, clip, logRet, mean, ok, std } from "./math";
import type { Strat } from "./strategies";
import type { Switch } from "./funds";
export type Regime = "bull" | "flat" | "bear";
export const REG: Record<Regime, { name: string; goal: string; how: string }> = {
  bull: { name: "صعودی", goal: "بیشتر از بازار سود بسازیم", how: "سهم و صندوق سهامی قوی‌تر، و آپشن با دید صعودی. حد ضررها با قیمت بالا می‌آیند." },
  flat: { name: "خنثی", goal: "از زمان و جابه‌جایی سود بگیریم", how: "درآمد ثابت، چرخش طلا، و استراتژی آپشنی که از بی‌حرکتی بازار سود می‌کند." },
  bear: { name: "نزولی", goal: "زیان نکنیم و از افت سود بگیریم", how: "سهام کمتر، طلا و درآمد ثابت بیشتر، و آپشن نزولی با زیان محدود." },
};
/** حالت بازار سهام از روند شاخص و پهنای بازار */
export function regime(eq: Pick<State, "name">, above: Num): Regime { if (eq.name === "ریزش" || (above !== null && above < 0.3)) return "bear"; return eq.name === "روند صعودی" && (above === null || above >= 0.5) ? "bull" : "flat"; }
export type Ev4 = "confirmed" | "risk" | "unproven" | "rejected" | "none";
export type Item = { id: string; act: "buy" | "sell" | "switch" | "option"; kind: "stock" | "gold" | "fund" | "fixed" | "option"; symbol: string; units: number; ref: number; lo: number; hi: number; value: number; stop: Num; target: Num; hold: number; hours: string; title: string; why: string; ev: Ev4; lines?: string[]; legs?: { symbol: string; side: 1 | -1; price: number }[]; side?: 1 | -1; near: number };
export type Guard = { id: number; symbol: string; kind: string; price: number; stop: number; target: number; old: Num; note: string; near: number };
export type Plan = { day: string; at: number; regime: Regime; items: Item[]; guards: Guard[]; levels: Level[]; notes: string[]; cash: number; total: number };
export const HOURS = { stock: "۹:۰۰ تا ۱۲:۳۰", fund: "۹:۰۰ تا ۱۲:۳۰", option: "۹:۰۰ تا ۱۲:۳۰", fixed: "۸:۳۰ تا ۱۸:۰۰", gold: "تا ۱۸:۰۰" } as const;
const TILL = { stock: 750, fund: 750, option: 750, fixed: 1080, gold: 1080 } as const, FROM = { stock: 540, fund: 540, option: 540, fixed: 510, gold: 540 } as const;
/** نوسان روزانه: بزرگ‌تر از ۲۰ و ۶۰ روزه، تا آرامش موقت حد ضرر را خیلی تنگ نکند */
export const daily = (h?: Series): number => { if (!h || h.v.length < 25) return 0.02; const r = logRet(h.v).filter(ok); return clip(Math.max(std(r.slice(-20)) ?? 0, std(r.slice(-60)) ?? 0), 0.0005, 0.06); };
const HOLD = 15, r0 = Math.round;
/** بازه خرید: تا نیم نوسان روزانه بالاتر دنبال قیمت می‌رویم، نه بیشتر. حد ضرر ۱٫۵ برابر نوسان دوره، هدف دو برابر فاصله حد ضرر */
export function levelsFor(ref: number, sd: number, act: "buy" | "sell", fixed = false) { if (fixed) return { lo: r0(ref * 0.998), hi: r0(ref * 1.002), stop: null, target: null }; if (act === "sell") return { lo: r0(ref * (1 - 0.7 * sd)), hi: r0(ref * (1 + 1.2 * sd)), stop: null, target: null }; const d = 1 - Math.exp((-1.5 * sd * Math.sqrt(HOLD)) / Math.SQRT2); return { lo: r0(ref * (1 - 1.2 * sd)), hi: r0(ref * (1 + 0.5 * sd)), stop: r0(ref * (1 - d)), target: r0(ref * (1 + 2 * d)) }; }
const nearOf = (sd: number) => clip(0.4 * sd, 0.004, 0.015);
export type FundTurn = { from: string; to: string; units: number; price: number; toPrice: number; frac: number; gain: number; cost: number; ev: Ev4 };
/** چقدر از یک صندوق نقد شود: فاصله وزن فعلی تا وزن پیشنهادی لیگ × اختیار لیگ؛ فقط اگر مزیت مستند از هزینه بیشتر باشد */
export function fundTurns(held: { symbol: string; units: number; price: number }[], picks: { symbol: string; votes: number }[], price: (s: string) => Num, excess: number, trust: number, days: number, cost: number, ev: Ev4): FundTurn[] {
  if (!held.length || !picks.length || trust <= 0) return []; const top = picks.filter((p) => p.votes > 0 && price(p.symbol)).slice(0, 5), tot = top.reduce((s, p) => s + p.votes, 0), own = held.reduce((s, h) => s + h.units * h.price, 0); if (!(tot > 0) || !(own > 0)) return []; const gain = (Math.max(0, excess) * Math.max(days, 21)) / 245; if (gain <= cost) return [];
  const want = new Map(top.map((p) => [p.symbol, p.votes / tot])), have = new Map(held.map((h) => [h.symbol, (h.units * h.price) / own])), dst = top.map((p) => ({ s: p.symbol, g: want.get(p.symbol)! - (have.get(p.symbol) ?? 0) })).filter((x) => x.g > 0).sort((a, b) => b.g - a.g); if (!dst.length) return [];
  return held.flatMap((h, i) => { const w = have.get(h.symbol)!, over = w - (want.get(h.symbol) ?? 0), frac = Math.min(1, (over / w) * trust); if (over < 0.1 || frac < 0.15) return []; const to = dst[i % dst.length].s; return [{ from: h.symbol, to, units: Math.floor(h.units * frac), price: h.price, toPrice: price(to)!, frac, gain, cost, ev }]; });
}
export type In = { day: string; at: number; regime: Regime; equity: number; risk: number; cash: number; total: number; own: boolean; move: Move; moveEv: Ev4; hist: Record<string, Series>; cls: (s: string) => Item["kind"]; ins: (s: string) => string | undefined;
  positions: { id: number; symbol: string; kind: string; side: number; qty: number; price: number; current: Num; stop: Num; target: Num }[]; gold: Switch[]; goldEv: Ev4; hop: HopOut | null; hopMoves: HopMove[]; turns: FundTurn[]; strats: Strat[]; stratEv: Ev4; real: Record<string, { mean: number; t: number | null }>; price: (s: string) => Num; notes: string[] };
const VIEW: Record<Regime, string[]> = { bull: ["صعودی"], flat: ["خنثی"], bear: ["نزولی"] };
export function makePlan(x: In): Plan {
  const items: Item[] = [], used = new Set<string>(), sd = (s: string) => daily(x.hist[s]), notes = [...x.notes];
  const push = (act: "buy" | "sell", symbol: string, units: number, ref: number, why: string, ev: Ev4, title?: string) => { const kind = x.cls(symbol), v = sd(symbol), L = levelsFor(ref, v, act, kind === "fixed"); if (units > 0) items.push({ id: `${act}:${symbol}`, act, kind, symbol, units, ref, ...L, value: units * ref, hold: kind === "fixed" ? 0 : HOLD, hours: HOURS[kind], title: title ?? `${act === "buy" ? "خرید" : "فروش"} ${symbol}`, why, ev, near: nearOf(v) }); used.add(symbol); };
  for (const o of x.move.orders) push(o.side, o.symbol, o.units, o.price, o.why, x.moveEv);
  // چرخش‌ها: فقط برای نمادی که در جابه‌جایی اصلی نیامده
  const swap = (from: string, to: string, units: number, pf: number, pt: number, why: string, ev: Ev4) => { if (used.has(from) || used.has(to) || !(units > 0)) return; push("sell", from, units, pf, `${why} پولش به ${to} می‌رود.`, ev, `نقد کردن ${from}`); push("buy", to, Math.floor((units * pf * 0.996) / pt), pt, `با پول ${from}.`, ev); }, qty = (s: string) => x.positions.filter((p) => p.symbol === s && p.side > 0).reduce((q, p) => q + p.qty, 0), p2 = (v: number) => `${(v * 100).toFixed(2)}٪`;
  for (const w of x.gold) if (w.go && x.goldEv !== "rejected") swap(w.from, w.to, Math.floor(qty(w.from) * (x.goldEv === "confirmed" ? 1 : 0.5)), w.sell_at, w.buy_at, `نسبت به عادتش ${p2(w.gap)} گران‌تر است؛ خالص انتظاری ۱۰ روزه ${p2(w.net)}.`, x.goldEv);
  for (const t of x.turns) swap(t.from, t.to, t.units, t.price, t.toPrice, `${(t.frac * 100).toFixed(0)}٪ از ${t.from} نقد شود؛ مزیت انتظاری ${p2(t.gain)} در برابر هزینه ${p2(t.cost)}.`, t.ev);
  const hopEv: Ev4 = x.hop?.status ?? "none"; if (x.hop && hopEv !== "rejected") for (const m of x.hopMoves) if (m.net > 0.15 * m.cost) swap(m.from, m.to, qty(m.from), x.price(m.from) ?? 0, x.price(m.to) ?? 1, `سود اضافه انتظاری ${p2(m.gain)} تا ۱۰ روز معاملاتی، هزینه ${p2(m.cost)}.`, hopEv);
  if (!x.move.orders.length && x.own && x.cash > 0.02 * x.total) { const s = x.hop?.best, p = s ? x.price(s) : null; if (s && p && !used.has(s)) push("buy", s, Math.floor((x.cash * 0.998) / p), p, "پول بیکار؛ تا فرصت بعدی سود روزانه بگیرد.", "none"); }
  // آپشن هم‌جهت با حالت بازار؛ فقط ترکیب با زیان محدود، حداکثر سه پایه، و اندازه بر اساس بودجه ریسک
  if (x.stratEv === "rejected") notes.push("ترکیب‌های آپشن در آزمون قیمت واقعی رد شده‌اند؛ امروز آپشن در برنامه نیست."); else {
    const lost = (n: string) => !!x.real[n] && x.real[n].mean < 0, k = x.stratEv === "confirmed" ? 1 : 0.5, C = x.strats.filter((s) => VIEW[x.regime].includes(s.view) && !lost(s.name) && s.legs.length <= 3 && !s.legs.some((l) => l.what === "ua") && s.pop >= 0.4 && s.ev > 0 && !s.est && s.max_loss < 0 && -s.max_loss <= 1.05 * s.capital).slice(0, 2); let left = Math.max(0, x.cash || (x.own ? 0 : x.equity)) * 0.15;
    for (const s of C) { const loss = -s.max_loss * 1000, capital = s.capital * 1000, n = Math.floor(Math.min((x.risk * k * x.equity) / loss, left / capital, s.capacity === null ? 1e9 : s.capacity / 2)); if (n < 1) continue; left -= n * capital; const v = sd(s.underlying), S = s.spot, up = s.view === "صعودی", dn = s.view === "نزولی", w = v * Math.sqrt(Math.min(HOLD, s.days * 0.7)), stop = up ? S * (1 - 1.2 * w) : dn ? S * (1 + 1.2 * w) : null, target = up ? S * (1 + 1.6 * w) : dn ? S * (1 - 1.6 * w) : null;
      items.push({ id: `option:${s.name}:${s.underlying}`, act: "option", kind: "option", symbol: s.underlying, units: n, ref: S, lo: r0(S * (1 - 0.7 * v)), hi: r0(S * (1 + 0.7 * v)), value: n * capital, stop: stop && r0(stop), target: target && r0(target), hold: Math.min(HOLD, s.days), hours: HOURS.option, title: `${s.name} روی ${s.underlying}`, side: up ? 1 : dn ? -1 : undefined, near: nearOf(v), ev: x.stratEv, legs: s.legs.map((l) => ({ symbol: l.symbol, side: l.side, price: l.price })), lines: s.legs.map((l) => `${l.side > 0 ? "خرید" : "فروش"} ${n} قرارداد ${l.symbol} ${l.side > 0 ? "حداکثر" : "حداقل"} ${r0(l.price * (l.side > 0 ? 1.02 : 0.98)).toLocaleString("fa-IR")}`), why: `احتمال سود ${(s.pop * 100).toFixed(0)}٪، بیشترین زیان ${r0(n * loss).toLocaleString("fa-IR")} ریال، ${s.days} روز تا سررسید.` }); }
    if (C.length && !items.some((i) => i.act === "option")) notes.push(`${C[0].name} روی ${C[0].underlying} مناسب بازار امروز بود، ولی با بودجه ریسک یا نقد فعلی یک قرارداد هم نمی‌شود.`);
    if (!C.length) notes.push(`ترکیب آپشنی مناسب بازار ${REG[x.regime].name} با زیان محدود پیدا نشد.`);
  }
  // نگهبانی دارایی‌ها: حد ضرر متحرک فقط بالا می‌آید
  const guards: Guard[] = x.positions.filter((p) => p.side > 0 && p.current && ["stock", "gold", "fund"].includes(p.kind) && x.cls(p.symbol) !== "fixed").map((p) => { const v = sd(p.symbol), L = levelsFor(p.current!, v, "buy"), s = p.stop && p.stop >= L.stop! * 0.99 ? p.stop : L.stop!, t = p.target ?? L.target!; return { id: p.id, symbol: p.symbol, kind: x.cls(p.symbol), price: p.current!, stop: s, target: t, old: p.stop, near: nearOf(v), note: !p.stop ? "حد ضرر نداشتی؛ این سطح پیشنهاد می‌شود" : s > p.stop * 1.005 ? "حد ضرر را بالا بیاور" : "همان حد ضرر بماند" }; });
  const levels: Level[] = []; for (const g of guards) levels.push({ id: `pos:${g.id}`, s: g.symbol, ins: x.ins(g.symbol), dn: g.stop, dnL: "حد ضرر", up: g.target, upL: "هدف", in: null, inL: "", near: g.near, from: FROM[g.kind as "stock"] ?? 540, till: TILL[g.kind as "stock"] ?? 750 });
  for (const i of items) { if (i.kind === "fixed") continue; const b = { s: i.symbol, ins: x.ins(i.symbol), near: i.near, from: FROM[i.kind], till: TILL[i.kind], dn: null, dnL: "", up: null, upL: "", inL: i.act === "sell" ? "بازه فروش" : i.act === "option" ? `بازه اجرای ${i.title}` : "بازه خرید" }; levels.push({ ...b, id: i.id, in: [i.lo, i.hi] }); }
  items.sort((a, b) => ({ sell: 0, switch: 1, buy: 2, option: 3 })[a.act] - ({ sell: 0, switch: 1, buy: 2, option: 3 })[b.act]);
  return { day: x.day, at: x.at, regime: x.regime, items, guards, levels, notes, cash: x.cash, total: x.total };
}
export function toSync(p: Plan): Sync {
  const c = (a: string) => p.items.filter((i) => i.act === a).length, L = p.items.filter((i) => i.kind !== "fixed").slice(0, 3).map((i) => `${i.title}: ${i.lo.toLocaleString("fa-IR")} تا ${i.hi.toLocaleString("fa-IR")}`), n = [[c("sell"), "فروش"], [c("buy"), "خرید"], [c("option"), "آپشن"]].filter((x) => x[0]).map((x) => `${x[0]} ${x[1]}`).join("، ");
  return { v: 1, day: p.day, title: `برنامه امروز، بازار ${REG[p.regime].name}`, body: [n || "امروز معامله‌ای لازم نیست؛ دارایی‌ها را نگه دار.", ...L].join("\n"), levels: p.levels };
}
/** روز اجرای برنامه: تا ۱۲:۳۰ همان روز، بعد از آن روز معاملاتی بعد */
export function planDay(day: string, min: number): string { const d = new Date(day + "T00:00:00Z"), off = () => [4, 5].includes(d.getUTCDay()); if (min > 750 && !off()) d.setUTCDate(d.getUTCDate() + 1); while (off()) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }

// ---------- کارنامه برنامه‌های قبلی ----------
export type Rec = { day: string; s: string; stop: number; target: number; hold: number; ev: Ev4 };
export type Done = Rec & { ret: number; end: "حد ضرر" | "هدف" | "پایان مهلت" | "باز"; days: number };
/** ورود با پایانی روز برنامه (نه بهترین قیمت بازه)؛ اگر حد ضرر رد شده باشد همان قیمت پایانی بدتر حساب می‌شود */
export function outcome(r: Rec, h?: Series): Done | null { if (!h) return null; const i = h.d.findIndex((d) => d >= r.day); if (i < 0) return null; const e = h.v[i]; for (let k = i + 1; k < h.v.length; k++) { const x = h.v[k] / e - 1; if (x <= r.stop) return { ...r, ret: x, end: "حد ضرر", days: k - i }; if (x >= r.target) return { ...r, ret: x, end: "هدف", days: k - i }; if (k - i >= r.hold) return { ...r, ret: x, end: "پایان مهلت", days: k - i }; } const n = h.v.length - 1; return { ...r, ret: h.v[n] / e - 1, end: "باز", days: n - i }; }
export function score(D: Done[]) { const C = D.filter((d) => d.end !== "باز"); return { all: D.length, closed: C.length, win: C.length ? C.filter((d) => d.ret > 0).length / C.length : null, mean: mean(C.map((d) => d.ret)), hit: C.filter((d) => d.end === "هدف").length, stop: C.filter((d) => d.end === "حد ضرر").length }; }
