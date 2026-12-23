import { describe, expect, it } from "vitest";
import { Assets, rng } from "../src/engine/allocate";
import { judge, pbo, spa } from "../src/engine/arena";
import { HKEYS, periods, smooth } from "../src/engine/horizon";
import { runLeague } from "../src/engine/league";
import { MODELS, ctx } from "../src/engine/models";
const nrm = (u: () => number) => Math.sqrt(-2 * Math.log(u() || 1e-9)) * Math.cos(2 * Math.PI * u()), day = (i: number) => new Date(Date.UTC(2016, 0, 1) + i * 864e5).toISOString().slice(0, 10);
export function world(n: number, seed: number, persist: number): Assets { const u = rng(seed); let mg = 0, me = 0; const a = { d: [], gold: [], eq: [], fix: [], brd: [] } as any; for (let i = 0; i < n; i++) { if (i % 120 === 0) { mg = persist * nrm(u); me = persist * nrm(u); } a.d.push(day(i)); a.gold.push(0.001 + mg + 0.012 * nrm(u)); a.eq.push(0.001 + me + 0.013 * nrm(u)); a.fix.push(0.001); a.brd.push(0.004 * nrm(u)); } return a; }
describe("لیگ مدل‌ها", () => {
  it("بیش از صد مدل با نام یکتا", () => { const n = MODELS.map((m) => m.fam + m.name); console.log("models", n.length, "families", new Set(MODELS.map((m) => m.fam)).size); expect(n.length).toBeGreaterThan(100); expect(new Set(n).size).toBe(n.length); });
  it("هیچ مدلی آینده را نمی‌بیند", () => {
    const a = world(1400, 2, 0.002), K = 1000, b: any = { ...a }; for (const k of ["gold", "eq", "brd"]) b[k] = (a as any)[k].map((x: number, i: number) => (i > K ? -x * 3 + 0.02 : x)); const A = ctx(a), B = ctx(b); const bad = MODELS.filter((m) => [700, 900, K].some((t) => { const x = m.f(A, t), y = m.f(B, t); return Math.abs(x[0] - y[0]) > 1e-9 || Math.abs(x[1] - y[1]) > 1e-9; })).map((m) => m.name); expect(bad).toEqual([]);
    for (const m of MODELS) for (const t of [300, 800, 1399]) for (const v of m.f(A, t)) { expect(Number.isFinite(v), m.name).toBe(true); expect(v, m.name).toBeGreaterThanOrEqual(0); expect(v, m.name).toBeLessThanOrEqual(2.01); }
  });
  it("داور هفته ناتمام را نمی‌بیند", () => { const u = rng(4), D = Array.from({ length: 12 }, () => Array.from({ length: 120 }, () => nrm(u))), E = D.map((d) => d.map((x, i) => (i >= 99 ? 50 : x))), fam = D.map((_, i) => "f" + (i % 4)); for (const h of ["hedge", "top", "best"] as const) { const a = judge({ fam, D }, h), b = judge({ fam, D: E }, h); expect(a.slice(0, 101)).toEqual(b.slice(0, 101)); expect(a[100].reduce((x, y) => x + y)).toBeCloseTo(1); } });
  it("SPA و PBO: صد مدل بی‌ارزش رد می‌شوند، یک مدل واقعی پیدا می‌شود", () => {
    let fp = 0, naive = 0, tp = 0, pb = 0; for (let s = 1; s <= 30; s++) { const u = rng(s), D = Array.from({ length: 100 }, () => Array.from({ length: 300 }, () => nrm(u))); const r = spa(D, 200); if (r.p < 0.05) fp++; const m = D[r.best].reduce((a, b) => a + b) / 300; if (m * Math.sqrt(300) > 1.96) naive++; pb += pbo(D) / 30; D[7] = D[7].map((x) => x + 0.3); if (spa(D, 200).p < 0.05) tp++; }
    console.log(`best-of-100 noise looks significant: ${naive}/30, SPA false alarms: ${fp}/30, SPA finds real: ${tp}/30, PBO on noise ${pb.toFixed(2)}`); expect(naive).toBeGreaterThan(24); expect(fp).toBeLessThanOrEqual(4); expect(tp).toBeGreaterThan(24); expect(pb).toBeGreaterThan(0.35);
  });
  it("کمیته در بازار بی‌روند ادعا نمی‌کند و در بازار رونددار جواب می‌دهد", () => {
    const st = (p: number) => Array.from({ length: 8 }, (_, i) => runLeague(world(2200, i + 1, p), "balanced")), t0 = Date.now(), z = st(0), y = st(0.003); console.log("ms per league", Math.round((Date.now() - t0) / 16), "noise", z.map((r) => r.status), "trend", y.map((r) => r.status)); const ex = (L: any[], k: number) => (L.reduce((s, r) => s + r.metas[k].excess, 0) / L.length * 100).toFixed(1); console.log("excess%/y  noise hedge/top/best/avg", [0, 1, 2, 3].map((k) => ex(z, k)), " trend", [0, 1, 2, 3].map((k) => ex(y, k)));
    expect(z.filter((r) => r.status === "confirmed").length).toBeLessThanOrEqual(1); expect(y.filter((r) => r.status === "confirmed").length).toBeGreaterThanOrEqual(6); for (const r of y) expect(r.target.gold + r.target.eq + r.target.fix).toBeCloseTo(1);
  }, 120000);
  it("بازده دوره‌ای: طول، تاریخ و مقدار", () => { const c = Array.from({ length: 30 }, (_, i) => [day(i), 1.01 ** i] as [string, number]), b = c.map(([d]) => [d, 1] as [string, number]), p = periods(c, b); expect(p.map((x) => x.days)).toEqual([3, 5, 21]); expect(p[1].s).toBeCloseTo(1.01 ** 5 - 1); expect([p[1].from, p[1].to]).toEqual([day(24), day(29)]); expect(p[1].roll!.n).toBe(5); expect(p[1].roll!.win).toBe(1); expect(p[2].roll).toBeNull(); expect(smooth([[1, 0], [0, 1]], 4)).toEqual([[1, 0], [0.5, 0.5]]); });
  it("هر پنج افق: بدون آینده‌بینی، بدون ادعای کاذب", () => {
    const a = world(1800, 5, 0.002), z = { ...a, gold: a.gold.map((x, i) => (i > 1500 ? -x : x)), eq: a.eq.map((x, i) => (i > 1500 ? -x + 0.01 : x)) }; let fp = 0; const T: string[] = [];
    for (const h of HKEYS) { const t0 = Date.now(), x = runLeague(a, "balanced", h), y = runLeague(z, "balanced", h), cut = (r: any) => { const c = r.naive_curve.filter((p: any) => p[0] < day(1500)); return c; }; expect(cut(x)).toEqual(cut(y)); expect(x.horizon).toBe(h); T.push(`${h}:${Math.round((Date.now() - t0) / 2)}ms`); for (let s = 1; s <= 4; s++) if (runLeague(world(2000, 40 + s, 0), "balanced", h).status === "confirmed") fp++; } console.log("horizons", T.join(" "), "false claims", fp, "/20"); expect(fp).toBeLessThanOrEqual(2);
  }, 200000);
});
