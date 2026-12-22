import { describe, expect, it } from "vitest";
import fx from "./fixture.json";
import * as M from "../src/engine/math";
import * as F from "../src/engine/funds";
import * as R from "../src/engine/rules";
import { putsFor } from "../src/engine/options";
import { invVol } from "../src/engine/portfolio";
import { tech } from "../src/engine/stocks";
import { adjust, lastOf, stitch, parseOptions, parseWatch } from "../src/data/market";
// مرجع: موتور پایتون (scripts/app_fixture.py). هر اختلاف یعنی یکی از دو نسخه خراب است.
const X = fx as any;
function same(a: any, b: any, path = "", tol = 1e-7): void {
  if (b === null || b === undefined) return void expect(a ?? null, path).toBeNull();
  if (typeof b === "number") { expect(typeof a, path).toBe("number"); return void expect(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${path}: ${a} ≠ ${b}`).toBe(true); }
  if (Array.isArray(b)) { expect(a.length, path).toBe(b.length); b.forEach((v, i) => same(a[i], v, `${path}[${i}]`, tol)); return; }
  if (typeof b === "object") { for (const k of Object.keys(b)) if (k in a) same(a[k], b[k], `${path}.${k}`, tol); return; }
  expect(a, path).toBe(b);
}
const P = (c: any) => ({ dates: X.dates, cols: c });
describe("برابری با پایتون", () => {
  it("حباب نسبی و ماندگاری", () => { const r = F.relative(P(X.bubble)); same(r.cols, X.rel); same(F.persistence(r), X.phi); });
  it("آزمون چرخش", () => { [[1, 0.0015], [3, 0]].forEach(([k, m], i) => { const s = F.simulate(P(X.bubble), P(X.px), k, m) as any, e = X.sim[i]; for (const f of ["from", "to", "weeks", "switches", "t", "halves", "oos", "strategy_annual", "base_annual", "status"]) same(s[f], e[f], f); }); });
  it("تکنیکال و آمار", () => { const s = X.stock; same(tech(s, new Map(X.dates.map((d: string, i: number) => [d, X.idx[i]])), X.dates), X.tech); same(F.histStats(s.v), X.stats); });
  it("فرمول‌های خالص", () => {
    const f = R.FEES.etf; same(R.conversion(10050, 700, 500, 10000, 60, f), X.conv); same(R.callFinancing(10000, 1500, 9000, 60), X.fin); same(R.coveredCall(10050, 700, 10500, 60, R.FEES.stock), X.cc); same(R.tabaee(5000, 100, 6000, 200), X.tab);
    same(R.sizeWithQueue(1e10, 0.01, 5000, 4600, 0.05, 2, R.FEES.stock), X.size);
    same([["call", 11000], ["put", 9000], ["call", 15000]].map(([k, x]) => R.optionMargin(k as any, 10000, x as number)), X.margin);
    const it: any = [0.2, 0.5, 0.9, null].map((vol) => ({ vol, target: 0 })); invVol(it, 0.3, 0.12); same(it.map((x: any) => x.target), X.inv);
  });
  it("بلک-شولز و نوسان ضمنی", () => { for (const [k, s, x, t, r, v, p, d] of X.bsm) { same(M.bsm(k, s, x, t, r, v), p); same(M.delta(k, s, x, t, r, v), d); same(M.impliedVol(k, p, s, x, t, r), v, "iv", 1e-5); } });
  it("طبقه صندوق از نام", () => { for (const [a, n, c] of X.names) expect(F.classify(a, n), a).toBe(c); });
  it("بیمه و کالر", () => { const o = X.opts.map((r: any) => ({ ...r, size: r.contract_size, bidVol: r.bid_vol, askVol: r.ask_vol, spot: r.ua_price, uaAsk: r.ua_ask, uaBlocked: false, etf: true, oi: 0, premium: null })); expect(X.puts.length).toBeGreaterThan(3); same(putsFor(o, "اهرم"), X.puts); });
});
describe("خواندن داده زنده", () => {
  const w = (o: any) => ({ insCode: "1", insID: "IRO1AAAA0001", lva: "فملي", lvc: "ملي مس", csv: "27 ", pcl: 1000, py: 980, pdv: 1010, qtj: 10, qtc: 10050, ztd: 5, pMax: 1029, pMin: 931, eps: 100, blDs: [{ n: 2, pmd: 1, qmd: 3, pmo: 9, qmo: 4 }, { n: 1, pmd: 1005, qmd: 7, pmo: 1012, qmo: 8 }], ...o });
  it("دیده‌بان", () => {
    const r = parseWatch([w({}), w({ insCode: "2", lva: "فملي2" }), w({ insCode: "3", insID: "IRTK", lva: "عيار", pRedTran: 990 }), w({ insCode: "4", insID: "IRB5", lva: "اوراق" }), w({ insCode: "5", lva: "تاصيكو", pRedTran: 12, qtj: 0 })], [{ insCode: 1, buy_I_Volume: 6, sell_I_Volume: 2, buy_CountI: 2, sell_CountI: 1, buy_N_Volume: 4, sell_N_Volume: 8 }], { "27": "فلزات" });
    expect(r.map((x) => [x.symbol, x.stock, x.nav])).toEqual([["فملی", true, null], ["عیار", false, 990], ["تاصیکو", true, null]]);
    expect(r[0]).toMatchObject({ sector: "فلزات", bid: 1005, ask: 1012, bidVol: 7, b5: 10, a5: 12, last: 1010, pe: 10.1, rb: 6030, nb: 2 }); expect(r[2].last).toBe(1000); expect(r[1].rb).toBeNull();
  });
  it("تعدیل سود، تجزیه واحد و ترتیب", () => { const h = adjust([{ dEven: 20240104, pClosing: 105, priceYesterday: 100 }, { dEven: 20240103, pClosing: 100, priceYesterday: 90 }, { dEven: 20240102, pClosing: 1000, priceYesterday: 999 }, { dEven: 20240101, pClosing: 990, priceYesterday: 1 }]); expect(h.d[0]).toBe("2024-01-01"); expect(h.v.map((x) => +x.toFixed(4))).toEqual([89.1, 90, 100, 105]); });
  it("وصل کردن روزهای تازه با تعدیل سود", () => { const o = { h: { d: ["1", "2", "3"], v: [90, 100, 110] }, val: [1, 2, 3] }; expect(stitch(o, { d: ["2", "3", "4"], v: [100, 110, 120] }, [2, 3, 4])).toEqual({ h: { d: ["1", "2", "3", "4"], v: [90, 100, 110, 120] }, val: [1, 2, 3, 4] }); const x = stitch(o, { d: ["3", "4"], v: [99, 100] }, [3, 4])!; expect(x.h.v[0]).toBeCloseTo(81); expect(stitch(o, { d: ["5"], v: [1] }, [1])).toBeNull(); });
  it("آخرین جلسه: ردیف خالی روز تازه رد می‌شود و نبود ارزش از حجم ساخته می‌شود", () => {
    const L = [{ dEven: 20261223, pClosing: 105, qTotCap: 0, qTotTran5J: 0 }, { dEven: 20261222, pClosing: 105, pDrCotVal: 106, priceYesterday: 100, qTotTran5J: 10 }, { dEven: 20261221, pClosing: 100, qTotCap: 5 }];
    expect(lastOf(L)).toMatchObject({ day: "2026-12-22", value: 1050, last: 106, prev: 100 }); expect(lastOf([L[0]])).toBeNull();
    // پاسخ واقعی «فولاد» ساعت ۲:۱۶ بامداد ۲ دی ۱۴۰۵: ردیف ۱ دی فقط پیش‌گشایش است
    expect(lastOf([{ priceYesterday: 5860, dEven: 20261222, hEven: 71032, pClosing: 5860, pDrCotVal: 5950, qTotTran5J: 0, qTotCap: 0 }, { dEven: 20261221, pClosing: 5860, pDrCotVal: 5950, priceYesterday: 5800, qTotTran5J: 100, qTotCap: 586000 }])!.day).toBe("2026-12-21");
  });
  it("آپشن: آخرین معامله پایه، نه پایانی", () => { const o = parseOptions([{ strikePrice: 900, endDate: "20270101", lval30_UA: "اهرم", pDrCotVal_UA: 1010, pClosing_UA: 1000, remainedDay: 30, contractSize: 1000, lVal18AFC_C: "ضهرم", lVal18AFC_P: "طهرم", pMeDem_C: 150, pMeOf_C: 154, qTotTran5J_C: 5, pDrCotVal_C: 151, pClosing_C: 149, qTotCap_C: 5, pMeDem_P: 0, pMeOf_P: 0, pClosing_P: 20 }], new Map(), 0.3); expect(o.map((x) => [x.symbol, x.spot, x.bid, x.last])).toEqual([["ضهرم", 1010, 150, 151], ["طهرم", 1010, null, 20]]); expect(o[0].iv).toBeGreaterThan(0); });
});
describe("حباب نسبی از خود قیمت", () => {
  it("بدون NAV هم همان صندوق ارزان را پیدا می‌کند", () => {
    const a = F.relative(F.deviations(P(X.px))), b = X.rel; let n = 0, xy = 0, xx = 0, yy = 0;
    for (const s of Object.keys(b)) b[s].forEach((y: any, t: number) => { const x = a.cols[s][t]; if (y !== null && x !== null) { n++; xy += x * y; xx += x * x; yy += y * y; } });
    const c = xy / Math.sqrt(xx * yy); console.log("correlation price-only vs NAV:", c.toFixed(3)); expect(n).toBeGreaterThan(2000); expect(c).toBeGreaterThan(0.9);
  });
});
