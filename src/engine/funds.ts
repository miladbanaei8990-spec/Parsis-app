// میز صندوق‌ها (برگردان fund_desk.py). تاریخچه NAV عمومی نیست؛ حباب نسبی از خود قیمت‌ها ساخته می‌شود:
// همه صندوق‌های طلا یک دارایی دارند ⇒ «عامل مشترک طلا» = میانه بازده روزانه گروه؛ انحراف هر صندوق از این عامل
// نسبت به عادت ۶۰ روزه خودش، همان گران یا ارزان شدن موقت است.
import { Num, Panel, Series, clip, logRet, mean, median, ok, panel, pctChange, pos, quantile, std, sum } from "./math";
import { FEES, GOLD, LEVERAGED, buyerPower, vol60 } from "./rules";
import type { Row, Tape } from "./types";

const F = FEES.etf;
export const LOOK = 60, HORIZON = 10, MARGIN = 0.0015, DEF_SPREAD = 0.0015, MIN_VALUE = 5e10;
export const CLASSES: Record<string, string> = { gold: "طلا", silver: "نقره", fixed: "درآمد ثابت", leveraged: "اهرمی", equity: "سهامی", sector: "بخشی", index: "شاخصی", mixed: "مختلط", estate: "املاک", commodity: "کالایی", other: "سایر" };

export function classify(symbol: string, name: string): string {
  const n = (name || "").replace(/\u200c/g, " ").trim();
  if (GOLD.has(symbol)) return "gold";
  if (n.includes("نقره") || symbol === "سیمین") return "silver";
  if (n.includes("طلا")) return "gold";
  if (n.includes("املاک") || n.includes("مستغلات") || symbol === "آتیمس") return "estate";
  if (LEVERAGED.has(symbol) || n.includes("اهرم")) return "leveraged";
  if (n.includes("ثابت") || /[-–]\s*د$/.test(n)) return "fixed";
  if (n.includes("مختلط")) return "mixed";
  if (n.includes("شاخص")) return "index";
  if ((n.includes("بخشی") && !n.includes("هستی بخش")) || /[-–]\s*ب$/.test(n)) return "sector";
  if (n.includes("سهام") || /[-–]\s*س$/.test(n)) return "equity";
  return n.includes("کالا") ? "commodity" : "other";
}

export const liqOf = (r: { value: number; liq?: number }) => Math.max(r.value, r.liq ?? 0);
export function tape(r: Row): Tape {
  const good = pos(r.bid) && pos(r.ask) && r.ask > r.bid;
  return {
    power: buyerPower(r.rb, r.nb, r.rs, r.ns), per_buy: pos(r.nb) && pos(r.rb) ? r.rb / r.nb : null, per_sell: pos(r.ns) && pos(r.rs) ? r.rs / r.ns : null,
    real_net: ok(r.rb) && ok(r.rs) ? r.rb - r.rs : null, real_net_pct: ok(r.rb) && ok(r.rs) && r.value ? (r.rb - r.rs) / r.value : null, legal_net: ok(r.lb) && ok(r.ls) ? r.lb - r.ls : null,
    spread: good ? (r.ask! - r.bid!) / ((r.ask! + r.bid!) / 2) : null, imbalance: ok(r.b5) && ok(r.a5) && r.b5 + r.a5 > 0 ? (r.b5 - r.a5) / (r.b5 + r.a5) : null,
    bid: pos(r.bid) ? r.bid : null, ask: pos(r.ask) ? r.ask : null, ask_vol: r.askVol, bid_vol: r.bidVol,
  };
}

/** انحراف لگاریتمی هر صندوق از عامل مشترک گروه */
export function deviations(px: Panel): Panel {
  const S = Object.keys(px.cols), R = Object.fromEntries(S.map((s) => [s, logRet(px.cols[s])]));
  let g = 0; const G = px.dates.map((_, t) => (g += median(S.map((s) => R[s][t])) ?? 0));
  return { dates: px.dates, cols: Object.fromEntries(S.map((s) => [s, px.cols[s].map((p, t) => (pos(p) ? Math.log(p) - G[t] : null))])) };
}
export function relative(b: Panel): Panel {
  const S = Object.keys(b.cols), out: Record<string, Num[]> = {};
  for (const s of S) {
    const c = b.cols[s]; let n = 0, tot = 0;
    out[s] = c.map((x, t) => {
      if (t > 0 && ok(c[t - 1])) { n++; tot += c[t - 1] as number; }
      if (t > LOOK && ok(c[t - 1 - LOOK])) { n--; tot -= c[t - 1 - LOOK] as number; }
      return ok(x) && n >= 30 ? x - tot / n : null;
    });
  }
  b.dates.forEach((_, t) => { const m = median(S.map((s) => out[s][t])); if (m != null) for (const s of S) if (ok(out[s][t])) out[s][t] = (out[s][t] as number) - m; });
  return { dates: b.dates, cols: out };
}
/** φ: ماندگاری روزانه (رگرسیون پنلی بدون عرض از مبدأ، بدون ۱٪ دو سر)، فقط تا ردیف end */
export function persistence(rel: Panel, end = rel.dates.length): Num {
  const x: number[] = [], y: number[] = [];
  for (const c of Object.values(rel.cols)) for (let t = 1; t < end; t++) if (ok(c[t]) && ok(c[t - 1])) { x.push(c[t - 1] as number); y.push(c[t] as number); }
  if (x.length < 200) return null;
  const lo = quantile(x, 0.01)!, hi = quantile(x, 0.99)!; let a = 0, d = 0;
  x.forEach((v, i) => { if (v >= lo && v <= hi) { a += v * y[i]; d += v * v; } });
  return d > 0 ? clip(a / d, 0, 0.999) : null;
}
export const gainOf = (a: number, b: number, phi: number, h = HORIZON) => (a - b) * (1 - phi ** h);
export const switchCost = (a: Num, b: Num) => F.sell + F.buy + ((a ?? DEF_SPREAD) + (b ?? DEF_SPREAD)) / 2;

export type BT = { ready: false; reason: string } | { ready: true; from: string; to: string; weeks: number; excess_annual: number; strategy_annual: number; base_annual: number; t: Num; halves: number[]; oos: number;
  switches: number; switches_per_year: number; status: "confirmed" | "unproven" | "rejected"; curve: [string, number][]; base_curve: [string, number][] };
const week = (d: string) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + ((7 - x.getUTCDay()) % 7)); return x.toISOString().slice(0, 10); };

/** آزمون پیش‌رونده: تصمیم با پایان روز t، اجرا با پایانی t+1، φ فقط از گذشته */
export function simulate(b: Panel, px: Panel, k = 1, margin = MARGIN, horizon = HORIZON): BT {
  const S = Object.keys(px.cols), n = px.dates.length;
  if (n < 200 || S.length < 3) return { ready: false, reason: "تاریخچه کافی نیست (حداقل ۲۰۰ روز و ۳ صندوق)" };
  const rel = relative(b), ret = Object.fromEntries(S.map((s) => [s, pctChange(px.cols[s])])), cost = switchCost(null, null);
  const first = px.dates.findIndex((_, t) => S.filter((s) => ok(rel.cols[s][t])).length >= 3);
  const start = Math.max(120, Math.max(first, 0) + 90);
  let phi: Num = null, held: string[] = [], sw = 0, from = ""; const A: number[] = [], B: number[] = [], D: string[] = [];
  const argmin = (r: Map<string, number>, skip: string[]) => { let best: string | null = null; for (const [s, v] of r) if (!skip.includes(s) && (best === null || v < r.get(best)!)) best = s; return best; };
  for (let t = start; t < n - 2; t++) {
    if (phi === null || (t - start) % 20 === 0) phi = persistence(rel, t + 1) || phi;
    const r = new Map<string, number>(); for (const s of S) if (ok(rel.cols[s][t]) && pos(px.cols[s][t]) && pos(px.cols[s][t + 1]) && pos(px.cols[s][t + 2])) r.set(s, rel.cols[s][t] as number);
    if (phi === null || r.size < 3) continue;
    let c = 0; held = held.filter((s) => r.has(s));
    while (held.length < k) { held.push(argmin(r, held)!); c += (F.buy + DEF_SPREAD / 2) / k; }
    const worst = held.reduce((a, s) => (r.get(s)! > r.get(a)! ? s : a)), best = argmin(r, held);
    if (best && gainOf(r.get(worst)!, r.get(best)!, phi, horizon) - cost > margin) { held[held.indexOf(worst)] = best; c += cost / k; sw++; }
    from ||= px.dates[t + 1];
    A.push(mean(held.map((s) => ret[s][t + 2]))! - c); B.push(mean([...r.keys()].map((s) => ret[s][t + 2]))!); D.push(px.dates[t + 2]);
  }
  if (A.length < 60) return { ready: false, reason: "دوره آزمون کوتاه است" };
  const W = new Map<string, number>(); A.forEach((a, i) => W.set(week(D[i]), (W.get(week(D[i])) ?? 0) + Math.log1p(a) - Math.log1p(B[i])));
  const ex = [...W.values()].filter((x) => x !== 0), sd = std(ex), t_ = ex.length > 8 && sd ? mean(ex)! / (sd / Math.sqrt(ex.length)) : null;
  const yrs = A.length / 245, grow = (a: number[]) => { let v = 1; return a.map((x) => (v *= 1 + x)); }, ca = grow(A), cb = grow(B), an = (c: number[]) => c[c.length - 1] ** (1 / yrs) - 1;
  const h = Math.floor(ex.length / 2), halves = [(mean(ex.slice(0, h)) ?? 0) * 52, (mean(ex.slice(h)) ?? 0) * 52], oos = (mean(ex.slice(Math.floor(ex.length * 0.7))) ?? 0) * 52;
  return { ready: true, from, to: D[D.length - 1], weeks: ex.length, strategy_annual: an(ca), base_annual: an(cb), excess_annual: an(ca) - an(cb), t: t_, halves, oos, switches: sw, switches_per_year: sw / yrs,
    status: t_ !== null && t_ >= 2 && Math.min(...halves) > 0 && oos > 0 ? "confirmed" : t_ !== null && t_ < 0 ? "rejected" : "unproven", curve: D.map((d, i) => [d, ca[i]]), base_curve: D.map((d, i) => [d, cb[i]]) };
}

export function histStats(v: readonly number[]) {
  const ret = (n: number) => (v.length > n ? v[v.length - 1] / v[v.length - 1 - n] - 1 : null), w = v.slice(-250); let m = -Infinity, dd = 0; for (const x of w) { m = Math.max(m, x); dd = Math.min(dd, x / m - 1); }
  return { r3: ret(3), r5: ret(5), r21: ret(21), r63: ret(63), r245: ret(245), vol: vol60(v), dd: v.length > 20 ? dd : null, spark: v.slice(-60) as number[] };
}
/** تاریخچه تا دیروز + قیمت لحظه‌ای امروز */
export const withLive = (s: Series, last: number, today: string): Series => { const d = [...s.d], v = [...s.v]; while (d.length && d[d.length - 1] >= today) { d.pop(); v.pop(); } return { d: [...d, today], v: [...v, last] }; };

export type TapeDay = { day: string; power: Num; value: number; real_net: Num; bubble: Num };
export type GoldRow = Tape & ReturnType<typeof histStats> & { symbol: string; name: string; price: number; nav: number; bubble: Num; bubble_avg60: Num; bubble_z: Num; bubble_pctl: Num; rel: Num; change: Num; value: number; r5_vs_group: Num;
  power_pctl: Num; vol_ratio: Num; real_net_5d: Num; liquid: boolean; verdict: string; why: string[]; history_days: number };
const pc = (x: number, d = 0) => `${x > 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;

/** روزهای انتهایی که کمتر از نیمی از صندوق‌ها قیمت دارند (ردیف زودهنگام یک صندوق) کنار می‌روند */
function trim(p: Panel): Panel { const C = Object.values(p.cols); let n = p.dates.length; while (n > 1 && C.filter((c) => ok(c[n - 1])).length < C.length / 2) n--; return n === p.dates.length ? p : { dates: p.dates.slice(0, n), cols: Object.fromEntries(Object.entries(p.cols).map(([k, c]) => [k, c.slice(0, n)])) }; }
export function goldTable(rows: Row[], hist: Record<string, Series>, tapes: Record<string, TapeDay[]>, today: string, traded: boolean) {
  const uni = rows.filter((r) => r.nav && classify(r.symbol, r.name) === "gold"), have = uni.filter((r) => hist[r.symbol]?.v.length > 30);
  const live = trim(panel(Object.fromEntries(have.map((r) => [r.symbol, traded ? withLive(hist[r.symbol], r.last, today) : hist[r.symbol]]))));
  const dev = deviations(live), n = live.dates.length, raw: Record<string, number> = {}, sd: Record<string, Num> = {}, cnt: Record<string, number> = {};
  for (const r of have) { const c = dev.cols[r.symbol], w = c.slice(Math.max(0, n - 1 - LOOK), n - 1).filter(ok); cnt[r.symbol] = c.filter(ok).length - 1; if (w.length >= 30 && ok(c[n - 1])) { raw[r.symbol] = (c[n - 1] as number) - mean(w)!; sd[r.symbol] = std(w); } }
  const med = median(Object.values(raw)) ?? 0, past: Panel = { dates: dev.dates.slice(0, -1), cols: Object.fromEntries(Object.entries(dev.cols).map(([k, c]) => [k, c.slice(0, -1)])) }, phi = persistence(relative(past));
  const out: GoldRow[] = uni.map((r) => {
    const s = r.symbol, t = tape(r), T = (tapes[s] ?? []).filter((x) => x.day < today).slice(-60), pw = T.map((x) => x.power).filter(pos), vs = T.slice(-21).map((x) => x.value).filter(pos), fl = T.slice(-5).map((x) => x.real_net).filter(ok), bb = T.map((x) => x.bubble).filter(ok);
    const bubble = r.last / r.nav! - 1, z = raw[s] !== undefined && sd[s] ? raw[s] / sd[s]! : null;
    return { symbol: s, name: r.name, price: r.last, nav: r.nav!, bubble, bubble_avg60: bb.length >= 30 ? mean(bb) : null, bubble_z: z, bubble_pctl: bb.length >= 30 ? bb.filter((x) => x <= bubble).length / bb.length : null, rel: raw[s] !== undefined ? raw[s] - med : null,
      change: r.prev ? r.last / r.prev - 1 : null, value: r.value, ...t, ...histStats((hist[s] ? (traded ? withLive(hist[s], r.last, today) : hist[s]) : { d: [], v: [] }).v), r5_vs_group: null, power_pctl: pw.length >= 20 && pos(t.power) ? pw.filter((x) => x <= t.power!).length / pw.length : null,
      vol_ratio: vs.length >= 10 && r.value ? r.value / median(vs)! : null, real_net_5d: fl.length >= 3 ? sum(fl) : null, liquid: liqOf(r) >= MIN_VALUE, verdict: "", why: [], history_days: Math.max(cnt[s] ?? 0, 0) };
  });
  const m5 = median(out.map((x) => x.r5));
  for (const x of out) { x.r5_vs_group = x.r5 !== null && m5 !== null ? x.r5 - m5 : null; [x.verdict, x.why] = verdict(x); }
  out.sort((a, b) => (a.rel ?? 9) - (b.rel ?? 9));
  return { rows: out, phi, half_life: phi && phi < 1 ? Math.log(0.5) / Math.log(phi) : null, count: out.length, skipped: uni.filter((r) => raw[r.symbol] === undefined).map((r) => r.symbol), median_bubble: median(out.map((x) => x.bubble)) };
}
function verdict(x: GoldRow): [string, string[]] {
  if (x.rel === null) return ["داده ناکافی", ["تاریخچه کمتر از ۳۰ روز است"]];
  const why: string[] = []; let s = 0;
  if (x.rel <= -0.004) { s += 2; why.push(`حباب نسبی ${pc(x.rel, 2)}: ارزان‌تر از عادت خودش و گروه`); } else if (x.rel >= 0.004) { s -= 2; why.push(`حباب نسبی ${pc(x.rel, 2)}: گران‌تر از عادت خودش و گروه`); }
  if (x.power !== null) { if (x.power >= 1.3) { s++; why.push(`قدرت خریدار حقیقی ${x.power.toFixed(2)}`); } else if (x.power <= 0.75) { s--; why.push(`قدرت خریدار حقیقی فقط ${x.power.toFixed(2)}`); } }
  if (x.real_net_pct !== null && Math.abs(x.real_net_pct) >= 0.1) { s += x.real_net_pct > 0 ? 1 : -1; why.push(`${x.real_net_pct > 0 ? "ورود" : "خروج"} پول حقیقی ${(Math.abs(x.real_net_pct) * 100).toFixed(0)}% ارزش معاملات`); }
  if (!x.liquid) return ["کم‌معامله", [...why, "ارزش معاملات برای ورود و خروج سریع کم است"]];
  return [s >= 2 ? "مقصد خوب" : s <= -2 ? "کاندید خروج" : "عادی", why.length ? why : ["نزدیک عادت خودش"]];
}
export type Switch = { from: string; to: string; gap: number; gain: number; cost: number; net: number; sell_at: number; buy_at: number; go: boolean; text: string };
type SwRow = Pick<GoldRow, "symbol" | "rel" | "liquid" | "ask_vol" | "spread" | "bid" | "ask" | "price">;
export function switches(rows: SwRow[], phi: Num, held: string[] | null, horizon = HORIZON): Switch[] {
  if (phi === null) return [];
  const good = rows.filter((r) => r.rel !== null && r.liquid && (r.ask_vol === null || r.ask_vol > 0)), out: Switch[] = [];
  for (const a of held?.length ? held : rows.filter((r) => (r.rel ?? 0) > 0).map((r) => r.symbol)) {
    const A = rows.find((r) => r.symbol === a); if (!A || A.rel === null) continue;
    let best: Switch | null = null;
    for (const B of good) { if (B.symbol === a) continue; const gain = gainOf(A.rel, B.rel!, phi, horizon), cost = switchCost(A.spread, B.spread); if (!best || gain - cost > best.net) best = { from: a, to: B.symbol, gap: A.rel - B.rel!, gain, cost, net: gain - cost, sell_at: A.bid ?? A.price, buy_at: B.ask ?? B.price, go: false, text: "" }; }
    if (best) { best.go = best.net > MARGIN; best.text = best.go ? `${a} را نقد کن و ${best.to} بخر` : `${a} را نگه دار؛ چرخش هزینه‌اش را درنمی‌آورد`; out.push(best); }
  }
  return out.sort((x, y) => y.net - x.net);
}

export type FundRow = Tape & { symbol: string; name: string; cls: string; cls_fa: string; price: number; nav: number; bubble: number; change: Num; value: number; liq: number; annual_63: Num; r3: Num; r5: Num; r21: Num; r63: Num; r245: Num; vol: Num; dd: Num };
export function allFunds(rows: Row[], hist: Record<string, Series>) {
  const out: FundRow[] = rows.filter((r) => r.nav).map((r) => {
    const cls = classify(r.symbol, r.name), h = hist[r.symbol], s = h && h.v.length > 5 ? histStats(h.v) : null;
    return { symbol: r.symbol, name: r.name, cls, cls_fa: CLASSES[cls], price: r.last, nav: r.nav!, bubble: r.last / r.nav! - 1, change: r.prev ? r.last / r.prev - 1 : null, value: r.value, liq: liqOf(r), annual_63: s?.r63 != null ? (1 + s.r63) ** (245 / 63) - 1 : null, ...tape(r), r3: s?.r3 ?? null, r5: s?.r5 ?? null, r21: s?.r21 ?? null, r63: s?.r63 ?? null, r245: s?.r245 ?? null, vol: s?.vol ?? null, dd: s?.dd ?? null };
  }).sort((a, b) => b.liq - a.liq);
  const fx = out.filter((x) => x.cls === "fixed" && x.annual_63 !== null && (x.vol ?? 1) < 0.05).map((x) => x.annual_63);
  return { rows: out, classes: Object.fromEntries(Object.keys(CLASSES).map((k) => [k, out.filter((x) => x.cls === k).length])), market_rf: fx.length >= 3 ? median(fx) : null, rf_funds: fx.length };
}
export type Funds = ReturnType<typeof allFunds>;
export type Gold = ReturnType<typeof goldTable>;
