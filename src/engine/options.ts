// آپشن و بیمه (برگردان insurance.py)
import { Num, bsm, delta, impliedVol, pos } from "./math";
import { FEES, callFinancing, conversion, coveredCall } from "./rules";
import type { Opt } from "./types";
const MAXSP = 0.15;
const quoteOk = (o: Opt) => pos(o.bid) && pos(o.ask) && (o.ask - o.bid) / ((o.ask + o.bid) / 2) <= MAXSP;
export const capacity = (...v: Num[]): Num => { const x = v.filter((a): a is number => a !== null && a !== undefined); return x.length ? Math.floor(Math.min(...x)) : null; };
export const premiumOf = (o: Pick<Opt, "bid" | "ask" | "last">): Num => (pos(o.bid) && pos(o.ask) && o.ask >= o.bid ? (o.bid + o.ask) / 2 : pos(o.last) ? o.last : null);
export function enrich(o: Omit<Opt, "premium" | "iv" | "delta">, rf: number): Opt {
  const r = Math.log(1 + rf), t = Math.max(o.days_left, 0) / 365, premium = premiumOf(o), iv = impliedVol(o.kind, premium, o.spot, o.strike, t, r);
  return { ...o, premium, iv, delta: iv ? delta(o.kind, o.spot, o.strike, t, r, iv) : null };
}
const spotOf = (o: Opt): [number, string] => (pos(o.uaAsk) ? [o.uaAsk, "ask"] : [o.spot, "last"]);
export type Put = { put: string; underlying: string; strike: number; days_left: number; ask: number; spot: number; cost_pct: number; cost_annual: number; floor_pct: number; size: number; iv: Num; capacity: Num; traded: boolean;
  collar: { call: string; call_strike: number; call_bid: number; net_cost: number; net_cost_pct: number; floor_pct: number; cap_pct: number; capacity: Num } | null };
export function putsFor(all: Opt[], ua: string, lo = 15, hi = 150): Put[] {
  const g = all.filter((o) => o.underlying === ua && o.days_left >= lo && o.days_left <= hi); if (!g.length) return [];
  const [s] = spotOf(g[0]), f = FEES[g[0].etf ? "etf" : "stock"], net = 1 - f.ex - f.tax;
  return g.filter((o) => o.kind === "put" && pos(o.ask) && o.strike >= 0.8 * s && o.strike <= 1.15 * s).map((o) => {
    const prem = o.ask! * (1 + f.oBuy), calls = g.filter((c) => c.kind === "call" && c.days_left === o.days_left && c.strike >= 1.03 * s && quoteOk(c)); let collar: Put["collar"] = null;
    if (calls.length) { const c = calls.reduce((a, b) => (Math.abs(b.bid! - o.ask!) < Math.abs(a.bid! - o.ask!) ? b : a)), n = prem - c.bid! * (1 - f.oSell); collar = { call: c.symbol, call_strike: c.strike, call_bid: c.bid!, net_cost: n, net_cost_pct: n / s, floor_pct: (o.strike * net - n) / s - 1, cap_pct: (c.strike * net - n) / s - 1, capacity: capacity(o.askVol, c.bidVol) }; }
    return { put: o.symbol, underlying: ua, strike: o.strike, days_left: o.days_left, ask: o.ask!, spot: s, cost_pct: prem / s, cost_annual: ((prem / s) * 365) / o.days_left, floor_pct: (o.strike * net - prem) / s - 1, size: o.size, iv: o.iv, capacity: capacity(o.askVol), traded: o.value > 0, collar };
  }).sort((a, b) => Number(!a.traded) - Number(!b.traded) || Math.abs(a.strike / s - 0.95) - Math.abs(b.strike / s - 0.95) || a.days_left - b.days_left);
}
export function carry(all: Opt[], rf: number) {
  const G = new Map<string, Opt[]>(); for (const o of all) if (o.days_left >= 7) { const k = `${o.underlying}|${o.expiry}|${o.strike}`; (G.get(k) ?? G.set(k, []).get(k)!).push(o); }
  const conversions = [], covered_calls = [], leverage = [];
  for (const g of G.values()) {
    const c = g.find((o) => o.kind === "call"), p = g.find((o) => o.kind === "put"), o = g[0], [s, q] = spotOf(o), f = FEES[o.etf ? "etf" : "stock"], d = o.days_left, base = { underlying: o.underlying, expiry: o.expiry, days_left: d, strike: o.strike, spot: s, spot_quote: q };
    if (c && pos(c.bid) && s > c.bid && quoteOk(c)) {
      const cap = capacity(c.bidVol); covered_calls.push({ ...base, call: c.symbol, executable: c.value > 0 && !o.uaBlocked && cap !== 0, ...coveredCall(s, c.bid, o.strike, d, f) });
      if (p && pos(p.ask)) { const x = conversion(s, c.bid, p.ask, o.strike, d, f), k = capacity(c.bidVol, p.askVol); if (x.payoff / x.cost > 0.6 && x.payoff / x.cost < 1.4) conversions.push({ ...base, call: c.symbol, put: p.symbol, capacity: k, executable: c.value > 0 && p.value > 0 && !o.uaBlocked && k !== 0, excess: (x.annual ?? 0) - rf, ...x }); }
    }
    if (c && pos(c.ask) && quoteOk(c) && c.value > 0) { const x = callFinancing(s, c.ask, o.strike, d); if (x && x.ret > -0.5) leverage.push({ ...base, call: c.symbol, ask: c.ask, delta: c.delta, breakeven_pct: (o.strike + c.ask) / s - 1, ...x }); }
  }
  conversions.sort((a, b) => Number(b.executable) - Number(a.executable) || (b.annual ?? -9) - (a.annual ?? -9)); covered_calls.sort((a, b) => Number(b.executable) - Number(a.executable) || (b.max_annual ?? -9) - (a.max_annual ?? -9)); leverage.sort((a, b) => (a.annual ?? 99) - (b.annual ?? 99));
  return { rf, conversions: conversions.slice(0, 40), covered_calls: covered_calls.filter((x) => x.strike / x.spot >= 0.9 && x.strike / x.spot <= 1.15).slice(0, 40), leverage: leverage.slice(0, 40), above_rf: conversions.filter((x) => x.executable && x.excess > 0).length };
}
export const reprice = (kind: "call" | "put", s: number, k: number, days: number, rf: number, iv: Num) => (days > 0 ? bsm(kind, s, k, days / 365, Math.log(1 + rf), iv ?? 0.5) : Math.max(0, kind === "call" ? s - k : k - s));
