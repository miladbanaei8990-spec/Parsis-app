import { describe, expect, it } from "vitest";
import { Assets, BASE, assets, bootP, decide, moves, rng, test as run, toMix, trusted } from "../src/engine/allocate";
import { bsm } from "../src/engine/math";
import { dist, evaluate, overlay, payoff, scan } from "../src/engine/strategies";
import { FEES } from "../src/engine/rules";
const nrm = (u: () => number) => Math.sqrt(-2 * Math.log(u() || 1e-9)) * Math.cos(2 * Math.PI * u());
const day = (i: number) => new Date(Date.UTC(2016, 0, 1) + i * 864e5).toISOString().slice(0, 10);
function world(n: number, seed: number, persist: number): Assets { const u = rng(seed); let mg = 0, me = 0; const a: Assets = { d: [], gold: [], eq: [], fix: [] }; for (let i = 0; i < n; i++) { if (i % 120 === 0) { mg = persist * nrm(u); me = persist * nrm(u); } a.d.push(day(i)); a.gold.push(0.001 + mg + 0.012 * nrm(u)); a.eq.push(0.001 + me + 0.013 * nrm(u)); a.fix.push(0.001); } return a; }
describe("تخصیص پویا", () => {
  it("بدون نگاه به آینده: تغییر آینده، گذشته را عوض نمی‌کند", () => {
    const a = world(1500, 1, 0.002), b: Assets = { ...a, gold: a.gold.map((x, i) => (i >= 1200 ? -0.05 : x)), eq: a.eq.map((x, i) => (i >= 1200 ? 0.05 : x)) }, x = run(a, "balanced") as any, y = run(b, "balanced") as any; const cut = (c: any) => c.curve.filter((p: any) => p[0] < day(1200)); expect(cut(x)).toEqual(cut(y)); expect(cut(x).length).toBeGreaterThan(800);
  });
  it("در بازار بی‌روند، مزیت ادعا نمی‌کند؛ در بازار رونددار پیدا می‌کند", () => {
    let noise = 0, trend = 0; for (let s = 1; s <= 20; s++) { if ((run(world(2000, s, 0), "balanced") as any).status === "confirmed") noise++; if ((run(world(2000, s, 0.003), "balanced") as any).status === "confirmed") trend++; } console.log("false positives", noise, "/20, detected", trend, "/20"); expect(noise).toBeLessThanOrEqual(2); expect(trend).toBeGreaterThanOrEqual(14);
  });
  it("طلا در ریزش ⇒ وزن طلا پایین و درآمد ثابت بالا", () => { const a = world(900, 3, 0); for (let i = 700; i < 900; i++) { a.gold[i] = -0.004 + (i % 2 ? 0.006 : -0.006); a.eq[i] = 0.004 + (i % 2 ? 0.006 : -0.006); } const d = decide(a, "balanced"); expect(d.gold.name).toBe("ریزش"); expect(d.eq.name).toBe("روند صعودی"); expect(d.target.gold).toBeLessThan(BASE.balanced.gold / 2); expect(d.target.eq).toBeGreaterThan(BASE.balanced.eq); expect(d.target.gold + d.target.eq + d.target.fix).toBeCloseTo(1); expect(Object.values(toMix(d.target, 1, "balanced")).reduce((x, y) => x + y)).toBeGreaterThan(97); });
  it("قاعده ردشده اجازه جابه‌جایی ندارد", () => { const a = world(900, 3, 0), d = decide(a, "balanced"), T = (status: string) => trusted({ ...d, target: { gold: 0.05, eq: 0.6, fix: 0.35 } }, { ready: true, status } as any).target; expect(T("rejected")).toEqual({ gold: 0.35, eq: 0.4, fix: 0.25 }); expect(T("unproven").gold).toBeCloseTo(0.2); expect(T("confirmed").eq).toBeCloseTo(0.6); });
  it("عامل طلا با خطای یک صندوق خراب نمی‌شود", () => { const s = (k: number) => ({ d: [0, 1, 2, 3].map(day), v: [100, 101, k, 103] }); const a = assets([s(102), s(102), s(900)], [s(102)], [s(102), s(102)]); expect(Math.abs(a.gold[1] - Math.log(102 / 101))).toBeLessThan(1e-9); });
  it("بوت‌استرپ", () => { const u = rng(5), z = Array.from({ length: 300 }, () => nrm(u)); expect(bootP(z.map((x) => x + 0.3))).toBeLessThan(0.02); expect(bootP(z.map((x) => x - 0.1))).toBeGreaterThan(0.3); });
  it("دستور جابه‌جایی: فروش طلا، خرید سهم و درآمد ثابت، بدون خرج بیش از پول آزاد", () => {
    const g: any = { rows: [{ symbol: "الف", rel: -0.01, liquid: true, ask: 100, price: 100 }, { symbol: "ب", rel: 0.02, liquid: true, ask: 100, price: 100 }] }, s: any = { rows: [1, 2, 3].map((i) => ({ symbol: "س" + i, state: "قابل خرید", plan: { entry: 50 }, blocks: [] })) }, f: any = { rows: [{ symbol: "ثابت", cls: "fixed", liq: 1, annual_63: 0.35, vol: 0.01, bubble: 0, ask: 10, price: 10 }] };
    const m = moves({ gold: 0.2, eq: 0.4, fix: 0.4 }, [{ symbol: "الف", cls: "gold", units: 5000, price: 100, value: 5e5 }, { symbol: "ب", cls: "gold", units: 5000, price: 100, value: 5e5 }], 0, g, s, f), sell = m.orders.filter((o) => o.side === "sell"), buy = m.orders.filter((o) => o.side === "buy"), S = (L: any[]) => L.reduce((a, o) => a + o.value, 0);
    expect(sell[0].symbol).toBe("ب"); expect(S(sell)).toBeCloseTo(8e5, -3); expect(S(buy)).toBeLessThan(S(sell)); expect(S(buy)).toBeGreaterThan(0.9 * S(sell)); expect(moves(m.target, [], 0, g, s, f).orders).toEqual([]);
  });
});
describe("استراتژی چندپایه", () => {
  const u = rng(9), h = { d: Array.from({ length: 700 }, (_, i) => day(i)), v: [] as number[] }; let p = 1000; for (let i = 0; i < 700; i++) h.v.push((p *= Math.exp(0.02 * nrm(u)))); const S = 10000, z = { buy: 0, sell: 0, oBuy: 0, oSell: 0, ex: 0, tax: 0 }, d = dist(h, S, 60, 0.3)!;
  const mk = (iv: number, sp = 0.01) => [35, 60].flatMap((days) => [8500, 9000, 9500, 10000, 10500, 11000, 11500].flatMap((k) => (["call", "put"] as const).map((kind) => { const x = bsm(kind, S, k, days / 365, Math.log(1.3), iv); return { symbol: kind + k + days, underlying: "u", kind, strike: k, expiry: "e", days_left: days, size: 1000, bid: x * (1 - sp), ask: x * (1 + sp), bidVol: 50, askVol: 50, value: 1e9, oi: 1, last: x, spot: S, uaAsk: null, uaBlocked: false, etf: true, premium: x, iv, delta: 0.5 } as any; })));
  it("میانگین توزیع = نرخ درآمد ثابت و نوسان درست", () => { expect(d.ST.reduce((a, b) => a + b) / d.ST.length / (S * 1.3 ** (60 / 365))).toBeCloseTo(1, 9); expect(d.vol).toBeGreaterThan(0.2); expect(d.vol).toBeLessThan(0.45); });
  it("نگه داشتن دارایی بدون کارمزد مازاد صفر دارد و سقف/کف اسپرد درست است", () => {
    expect(Math.abs(evaluate("", "خنثی", "u", [{ side: 1, what: "ua", symbol: "u", strike: 0, price: S }], d, 0.3, z, null, null, false).ev)).toBeLessThan(1e-6);
    const x = evaluate("", "صعودی", "u", [{ side: 1, what: "call", symbol: "a", strike: 10000, price: 600 }, { side: -1, what: "call", symbol: "b", strike: 11000, price: 250 }], d, 0.3, z, null, null, false); expect(x.max_gain).toBeCloseTo(650); expect(x.max_loss).toBeCloseTo(-350); expect(x.even[0]).toBeCloseTo(10350);
    expect(payoff([{ side: 1, what: "ua", symbol: "u", strike: 0, price: S }, { side: -1, what: "call", symbol: "c", strike: 11000, price: 1 }], 20000, FEES.stock)).toBeCloseTo(11000 * (1 - 0.0055));
  });
  it("اختیار گران ⇒ فروش نوسان؛ اختیار ارزان ⇒ خرید نوسان؛ قیمت منصفانه ⇒ تقریباً هیچ", () => {
    const n = (iv: number) => scan(mk(iv), { u: h }, 0.3), rich = n(d.vol * 1.6), cheap = n(d.vol * 0.55), has = (r: any, k: string) => r.rows.some((x: any) => x.name === k); expect(has(rich, "کاوردکال")).toBe(true); expect(has(rich, "استرادل خرید")).toBe(false); expect(has(cheap, "استرادل خرید")).toBe(true); expect(has(cheap, "کاوردکال")).toBe(false); expect(rich.vols[0].ratio).toBeGreaterThan(1.4); const fair = scan(mk(d.vol, 0.03), { u: h }, 0.3).rows; console.log("fair-price leftovers", fair.map((x) => `${x.name} ${(x.ev_pct * 100).toFixed(1)}%`)); expect(fair.filter((x) => x.score > 0.1).length).toBeLessThanOrEqual(2);
  });
  it("کاوردکال روی دارایی فقط با اختیار گران و روند غیرتند", () => { const a = (iv: number, t: number) => overlay("u", 5500, mk(iv), h, 0.3, t).find((x) => x.name === "کاوردکال")!; expect(a(d.vol * 1.6, 0).advice).toBe("پیشنهاد"); expect(a(d.vol * 1.6, 0).contracts).toBe(5); expect(a(d.vol * 1.6, 0).cash).toBeGreaterThan(0); expect(a(d.vol * 1.6, 0.8).advice).toBe("ممکن"); expect(a(d.vol * 0.6, 0).advice).toBe("ممکن"); expect(overlay("u", 500, mk(0.5), h, 0.3, 0)).toEqual([]); });
});
