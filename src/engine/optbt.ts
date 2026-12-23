// آیا رتبه‌بندی استراتژی‌ها واقعاً کار می‌کند؟ آزمون با قیمت پایانی واقعی خود قراردادها:
// هر هفته همان موتور با داده همان روز همه ترکیب‌ها را رتبه می‌دهد؛ ۱۵ روز معاملاتی بعد نتیجه واقعی خوانده می‌شود.
import { Series, mean, ok, std } from "./math"; import { enrich } from "./options"; import { FEES } from "./rules"; import { combos } from "./strategies";
import type { Kind } from "./math"; import type { Opt } from "./types";
export type Contract = { symbol: string; underlying: string; kind: Kind; strike: number; expiry: string; etf: boolean; d: string[]; v: number[]; val: number[] };
export type OptBt = { hold: number; entries: number; dates: number; trades: number; from: string; to: string; ic: number; ic_t: number | null; top: number; all: number; edge_t: number | null; status: "confirmed" | "unproven" | "rejected"; kinds: { name: string; n: number; dates: number; mean: number; win: number; t: number | null }[] };
const HS = 0.015, rank = (x: number[]) => { const o = x.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), z: number[] = []; o.forEach(([, i], k) => { z[i] = k; }); return z; };
const corr = (a: number[], b: number[]) => { const ma = mean(a)!, mb = mean(b)!; let p = 0, x = 0, y = 0; a.forEach((v, i) => { p += (v - ma) * (b[i] - mb); x += (v - ma) ** 2; y += (b[i] - mb) ** 2; }); return p / Math.sqrt(x * y) || 0; };
export function optBacktest(K: Contract[], ua: Record<string, Series>, rf: number, HOLD = 15, tick?: (x: number) => void): OptBt {
  const U = [...new Set(K.map((k) => k.underlying))].filter((u) => ua[u]), at = new Map(K.map((k) => [k.symbol, new Map(k.d.map((d, i) => [d, k.val[i] > 0 ? k.v[i] : NaN]))])), G: { d: string; ic: number; top: number; all: number }[] = [], by = new Map<string, Map<string, number[]>>(); let trades = 0, done = 0;
  for (const u of U) {
    const h = ua[u], n = h.d.length, C = K.filter((k) => k.underlying === u), f = FEES[C[0].etf ? "etf" : "stock"];
    for (let t = Math.max(130, n - 65 - HOLD); t + HOLD < n; t += 5) {
      const d = h.d[t], S = h.v[t], x = h.d[t + HOLD], S1 = h.v[t + HOLD], O: Opt[] = C.flatMap((k) => { const p = at.get(k.symbol)!.get(d), days = Math.round((Date.parse(k.expiry) - Date.parse(d)) / 864e5); return ok(p) && p > 1 && days >= Math.max(10, Math.ceil(HOLD * 1.6)) && days <= 130 ? [enrich({ symbol: k.symbol, underlying: u, kind: k.kind, strike: k.strike, expiry: k.expiry, days_left: days, size: 1000, bid: p * (1 - HS), ask: p * (1 + HS), bidVol: null, askVol: null, value: 1, oi: 1, last: p, spot: S, uaAsk: null, uaBlocked: false, etf: k.etf }, rf)] : []; });
      if (O.length < 4) continue; const px = (s: string) => { for (let j = 0; j < Math.min(3, HOLD); j++) { const p = at.get(s)!.get(h.d[t + HOLD - j]); if (ok(p)) return p; } return NaN; }, cal = (Date.parse(x) - Date.parse(d)) / 864e5;
      const E = combos(O, { [u]: { d: h.d.slice(0, t + 1), v: h.v.slice(0, t + 1) } }, rf, 250).out.flatMap((c) => { let v = 0; for (const l of c.legs) { if (l.what === "ua") { v += S1 * (1 - f.sell); continue; } const p = px(l.symbol); if (!ok(p)) return []; v += l.side * p * (1 - l.side * (HS + (l.side > 0 ? f.oSell : f.oBuy))); } const y = (v - c.net) / c.capital - ((1 + rf) ** (cal / 365) - 1); return Math.abs(y) < 5 ? [{ name: c.name, s: c.score, y }] : []; });
      if (E.length < 12) continue; trades += E.length; const o = [...E].sort((a, b) => b.s - a.s), k = Math.max(3, Math.round(E.length / 10)); G.push({ d, ic: corr(rank(E.map((e) => e.s)), rank(E.map((e) => e.y))), top: mean(o.slice(0, k).map((e) => e.y))!, all: mean(E.map((e) => e.y))! });
      for (const e of E) { const m = by.get(e.name) ?? new Map<string, number[]>(); by.set(e.name, m); (m.get(d) ?? m.set(d, []).get(d)!).push(e.y); }
    }
    tick?.(++done / U.length);
  }
  if (G.length < 6) throw new Error("قرارداد با معامله کافی برای آزمون پیدا نشد");
  // هم‌پوشانی: ورود هر ۵ روز با نگهداری HOLD روز ⇒ فقط بخشی از تاریخ‌ها مستقل‌اند
  const days = [...new Set(G.map((g) => g.d))].sort(), daily = (f: (g: (typeof G)[0]) => number) => days.map((d) => mean(G.filter((g) => g.d === d).map(f))!), tt = (x: number[]) => { const n = x.length / Math.max(1, HOLD / 5), s = std(x); return n >= 3 && s && s > 1e-4 ? mean(x)! / (s / Math.sqrt(n)) : null; }, I = daily((g) => g.ic), X = daily((g) => g.top - g.all), et = tt(X), it = tt(I);
  return { hold: HOLD, entries: G.length, dates: days.length, trades, from: days[0], to: days[days.length - 1], ic: mean(I)!, ic_t: it, top: mean(daily((g) => g.top))!, all: mean(daily((g) => g.all))!, edge_t: et, status: (et ?? 0) >= 2 && (it ?? 0) > 1 ? "confirmed" : mean(X)! < 0 ? "rejected" : "unproven", kinds: [...by].map(([name, m]) => { const x = [...m.values()].map((v) => mean(v)!), a = [...m.values()].flat(); return { name, n: a.length, dates: x.length, mean: mean(x)!, win: a.filter((v) => v > 0).length / a.length, t: tt(x) }; }).sort((a, b) => b.mean - a.mean) };
}
