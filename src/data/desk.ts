// هماهنگ‌کننده: داده زنده ⇒ موتورها ⇒ صفحه‌ها. نتیجه‌ها تا تازه شدن بازار نگه داشته می‌شوند.
import { BT, Gold, Funds, TapeDay, allFunds, classify, deviations, goldTable, liqOf, simulate, switches, tape } from "../engine/funds";
import { Num, Series, panel, pos, mean, std } from "../engine/math";
import { Assets, Held, Profile, assets, moves, trusted } from "../engine/allocate";
import { HKEYS, HKey, HORIZON, Period, periods } from "../engine/horizon";
import type { LeagueOut } from "../engine/league";
import type { OptBt } from "../engine/optbt";
import type { XOut } from "../engine/xs";
import { peek, solve, work } from "./compute";
import { carry, putsFor } from "../engine/options";
import { Args, Port, build } from "../engine/portfolio";
import { FEES, LEVERAGED, fundFee } from "../engine/rules";
import { Ev, Extra, Level, check, fresh, tehran } from "../engine/alerts";
import { HopOut, hopMoves } from "../engine/hop";
import { Done, Item as PItem, Plan, Rec, fundTurns, makePlan, outcome, planDay, regime, toSync } from "../engine/plan";
import { TRUST } from "../engine/allocate";
import { DeskOut, Idea, Tilt, runDesk } from "../engine/optdesk"; import { trendOf } from "../engine/sim"; import { Flow, Liq, flow, tradable } from "../engine/liquid"; import { Smart, smart } from "../engine/levels"; import { Verdict, optVerdict, stockVerdict } from "../engine/verdict"; import { Goal, goalSim } from "../engine/goal"; import type { ExitOut } from "../engine/exits"; import { clip } from "../engine/math"; import { daily, ideaItem } from "../engine/plan";
import { cloud, follow, sync } from "./cloud"; import { breaks, faDate, isOff } from "../engine/calendar";
import { FLine, Fill, apply, levelsNow, linesOf, realized, undo } from "../engine/fills";
import { Stocks, pickUniverse, screen } from "../engine/stocks";
import { overlay, scan } from "../engine/strategies";
import type { Opt, Position } from "../engine/types";
import { kvGet, kvSet, lsGet, lsSet, settings } from "./db";
import * as M from "./market"; import { status } from "./market";

export const RF = 0.3; const memo = new Map<string, { at: number; v: unknown }>();
async function once<T>(k: string, f: (m: M.Market) => Promise<T>): Promise<T> { const m = await M.market(), c = memo.get(k); if (c && c.at === m.at) return c.v as T; const v = await f(m); memo.set(k, { at: m.at, v }); return v; }
export const refresh = async () => { await M.market(true); };

// ---------- طلا ----------
export const goldRows = (m: M.Market) => m.rows.filter((r) => r.nav && classify(r.symbol, r.name) === "gold");
export const gold = () => once("gold", async (m): Promise<Gold & { hist: Record<string, Series> }> => {
  const g = goldRows(m), hist = await M.histories(g, 700, "تاریخچه صندوق‌های طلا");
  await M.fillSession(m, g); await M.fillFlow(m, g, "حقیقی و حقوقی صندوق‌های طلا"); const T: Record<string, TapeDay[]> = {}, day = M.today();
  await Promise.all(g.map(async (r) => { const old = (await kvGet<TapeDay[]>("t:" + r.symbol)) ?? []; T[r.symbol] = old; if (m.source === "tsetmc" && m.traded && r.value > 0 && !M.isOpen() && !old.some((x) => x.day === day) && hist[r.symbol]?.d.includes(day)) { const t = tape(r); T[r.symbol] = [...old, { day, power: t.power, value: r.value, real_net: t.real_net, bubble: r.last / r.nav! - 1 }].slice(-260); void kvSet("t:" + r.symbol, T[r.symbol]); } }));
  return { ...goldTable(m.rows, hist, T, day, M.isOpen() && m.traded), hist };
});
export const goldBacktest = (k = 1) => once("bt" + k, async (): Promise<BT> => { const px = panel((await gold()).hist); return simulate(deviations(px), px, k); });
export async function goldOne(symbol: string) {
  const g = await gold(), dev = deviations(panel(g.hist)), c = dev.cols[symbol]; if (!c) throw new Error("تاریخچه این صندوق نرسید"); const i0 = Math.max(0, c.length - 250), avg = c.map((_, t) => { const w = c.slice(Math.max(0, t - 60), t).filter((x): x is number => x !== null); return w.length >= 30 ? mean(w) : null; }), lvl = mean(c.slice(i0)) ?? 0, S = (a: Num[]) => a.slice(i0).flatMap((x, i): [string, number][] => (x === null ? [] : [[dev.dates[i0 + i], x - lvl]]));
  return { bubble: S(c), avg: S(avg) };
}
/** صدک قدرت خریدار و حجم نسبی از تاریخچه رسمی حقیقی/حقوقی یک صندوق */
export async function flowContext(symbol: string) {
  const m = await M.market(), r = m.rows.find((x) => x.symbol === symbol); if (!r) return null; const h = (await M.clientHistory(r.ins)).filter((x) => x.day < M.today()).slice(-60), p = tape(r).power, pw = h.map((x) => x.power).filter(pos), v = h.slice(-21).map((x) => x.value).filter(pos).sort((a, b) => a - b);
  return { power_pctl: pos(p) && pw.length >= 20 ? pw.filter((x) => x <= p).length / pw.length : null, vol_ratio: v.length >= 10 ? r.value / v[Math.floor(v.length / 2)] : null, real_net_5d: h.slice(-5).reduce((s, x) => s + x.real_net, 0), power: h.map((x) => [x.day, x.power ?? 0] as [string, number]), net: h.map((x) => [x.day, x.real_net] as [string, number]) };
}
// ---------- صندوق‌ها، سهام، آپشن ----------
export const funds = () => once("funds", async (m): Promise<Funds & { hist: Record<string, Series> }> => {
  const f = m.rows.filter((r) => r.nav && classify(r.symbol, r.name) !== "gold").sort((a, b) => liqOf(b) - liqOf(a) || (b.mcap ?? 0) - (a.mcap ?? 0)), full = f.filter((r) => liqOf(r) > 0).length < 60, cls = (r: (typeof f)[0]) => classify(r.symbol, r.name), want = [...f.filter((r) => cls(r) === "fixed").slice(0, full ? 40 : 25), ...f.filter((r) => cls(r) !== "fixed").slice(0, full ? 80 : 45)];
  const hist = { ...(await gold()).hist, ...(await M.histories(want, 260, "تاریخچه صندوق‌ها")) }; await M.fillSession(m, f); return { ...allFunds(m.rows, hist), hist };
});
export const stocks = () => once("stocks", async (m): Promise<Stocks & { hist: Record<string, Series>; pending: number }> => {
  const S = m.rows.filter((r) => r.stock), known = S.filter((r) => liqOf(r) >= 3e10).length >= 60, cand = known ? pickUniverse(m.rows) : S.sort((a, b) => (b.mcap ?? 0) - (a.mcap ?? 0)).slice(0, 160), [ew, hist] = await Promise.all([M.index("ew"), M.histories(cand, 300, "تاریخچه سهم‌های پرمعامله")]); await M.fillSession(m, cand);
  const u = pickUniverse(m.rows); await M.fillFlow(m, u, "حقیقی و حقوقی سهم‌ها"); const s = settings(), r = screen(m.rows, hist, ew, s.equity, s.risk); return { ...r, hist, pending: u.filter((x) => !hist[x.symbol]).length };
});
export const rf = async () => { try { return (await funds()).market_rf ?? RF; } catch { return RF; } };
export const options = () => once("options", async (m): Promise<Opt[]> => M.chain(m, RF));
export const optionCarry = async () => carry(await options(), await rf());
export async function insurable() { const o = await options(), v: Record<string, number> = {}; for (const x of o) if (x.kind === "put") v[x.underlying] = (v[x.underlying] ?? 0) + x.value; return Object.entries(v).sort((a, b) => b[1] - a[1]).map(([k]) => k); }
export const insure = async (s: string) => putsFor(await options(), s).slice(0, 25);
export async function portfolio(a: Args): Promise<Port & { past: Period[] }> {
  const [st, gd, fn, ix, op] = [await stocks(), await gold(), await funds(), await M.index("total"), a.insurance === "put" || a.insurance === "collar" ? await options().catch(() => null) : null], all = { ...fn.hist, ...st.hist }, keep: Record<string, Series> = {}; for (const [k, h] of Object.entries(all)) if (h.v.length > 60) keep[k] = h; const P = build(a, st, gd, fn, op, keep, ix, RF), I = P.items.filter((x) => keep[x.symbol]), pn = panel(Object.fromEntries(I.map((x) => [x.symbol, keep[x.symbol]]))), day = (1 + P.rf) ** (1 / 245) - 1, w0 = I.reduce((s, x) => s + x.weight, 0);
  // گذشته همین ترکیب با وزن ثابت؛ نمادی که آن روز قیمت ندارد بازده درآمد ثابت می‌گیرد
  let v = 1, b = 1; const last = I.map(() => 0), c: [string, number][] = [], q: [string, number][] = []; if (w0 > 0.5) pn.dates.slice(-246).forEach((d, i) => { const t = pn.dates.length - Math.min(246, pn.dates.length) + i; let g = 0; I.forEach((x, k) => { const p = pn.cols[x.symbol][t]; if (p) { if (last[k] && i) g += (x.weight / w0) * (p / last[k] - 1); last[k] = p; } else if (!last[k]) g += (x.weight / w0) * day; }); if (i) { v *= 1 + g; b *= 1 + day; } c.push([d, v]); q.push([d, b]); });
  return { ...P, past: c.length > 4 ? periods(c, q) : [] };
}

// ---------- تخصیص پویا ----------
const LONG_G = ["طلا", "عیار", "زر", "کهربا", "گوهر", "مثقال"], LONG_F = ["اعتماد", "کمند", "پارند", "آکورد", "امین یکم", "فیروزا", "افران", "سپر"];
const longAssets = () => once("assets", async (m): Promise<Assets> => {
  const choose = (cls: string, names: string[], n: number) => { const r = m.rows.filter((x) => x.nav && classify(x.symbol, x.name) === cls), a = r.filter((x) => names.includes(x.symbol)); return [...a, ...r.filter((x) => !a.includes(x)).sort((x, y) => liqOf(y) - liqOf(x)).slice(0, Math.max(0, n - a.length))]; }, G = choose("gold", LONG_G, 6), F = choose("fixed", LONG_F, 6);
  const h = await M.histories([...G, ...F], 2600, "تاریخچه بلندمدت طلا و درآمد ثابت"), [t, e] = [await M.index("total"), await M.index("ew")], S = (L: typeof G) => L.map((x) => h[x.symbol]).filter((x) => x && x.v.length > 60);
  return assets(S(G), [t, e], S(F));
});
/** لیگ مدل‌ها؛ نتیجه برای هر جلسه و نیمرخ یک بار حساب می‌شود */
export async function league(p: Profile = settings().profile, h: HKey = settings().horizon): Promise<LeagueOut> { const a = await longAssets(); return solve<LeagueOut>("league", `league${p}-${h}`, `${a.d[a.d.length - 1]}|${a.d.length}`, () => [a, p, h]); }
export async function decision() { const L = await league(); return { ...trusted({ ...L.decision, target: L.target }, { ready: true, status: L.status } as Parameters<typeof trusted>[1]), league: L }; }
const xsRun = async (k: string, rows: { symbol: string; ins: string }[], h: Record<string, Series>, stock: boolean, Ks: number[], cost: number, hk: HKey) => { const R = rows.filter((r) => h[r.symbol]?.v.length > 200), last = R.map((r) => h[r.symbol].d[h[r.symbol].d.length - 1]).sort().pop() ?? ""; return solve<XOut>("xs", `${k}-${hk}`, `${last}|${R.length}`, () => [Object.fromEntries(R.map((r) => [r.symbol, h[r.symbol]])), Object.fromEntries(R.map((r) => [r.symbol, M.values(r.ins)])), stock, Ks, cost, hk]); };
export async function goldLeague(h: HKey = settings().horizon) { const m = await M.market(), g = await gold(), ok = new Set(g.rows.filter((r) => r.liquid).map((r) => r.symbol)), R = goldRows(m).filter((r) => ok.has(r.symbol)); return xsRun("gold", R, await M.histories(R, 1500, "تاریخچه بلندمدت صندوق‌های طلا"), false, [3, 6], 0.002, h); }
export async function stockLeague(h: HKey = settings().horizon) { const m = await M.market(); await stocks(); const R = pickUniverse(m.rows).slice(0, 80); return xsRun("stock", R, await M.histories(R, 1200, "تاریخچه پنج‌ساله سهم‌ها"), true, [8, 15], 0.0075, h); }
/** صندوق‌های سهامی، بخشی و شاخصی: کدام بخش بازار؟ */
const turnCost = () => { const f = fundFee("equity", settings().fee); return f.buy + f.sell + 0.003; };
export async function fundLeague(h: HKey = settings().horizon) { const m = await M.market(), f = await funds(), ok = new Set(f.rows.filter((r) => ["equity", "sector", "index"].includes(r.cls) && r.liq >= 1e10).slice(0, 45).map((r) => r.symbol)), R = m.rows.filter((r) => ok.has(r.symbol)); return xsRun("fund" + settings().fee, R, await M.histories(R, 1200, "تاریخچه صندوق‌های سهامی و بخشی"), false, [3, 6], turnCost() / 2, h); }
const fixedHist = () => once("fixedh", async (m) => { const f = await funds(), ok = new Set(f.rows.filter((r) => r.cls === "fixed" && r.liq >= 1e10).slice(0, 40).map((r) => r.symbol)); return M.histories(m.rows.filter((r) => ok.has(r.symbol)), 700, "تاریخچه صندوق‌های درآمد ثابت"); });
export async function hop(): Promise<HopOut> { const h = await fixedHist(), k = Object.keys(h), last = k.map((s) => h[s].d[h[s].d.length - 1]).sort().pop() ?? "", t = settings().fee; return solve<HopOut>("hop", "hop" + t, `${last}|${k.length}`, () => [h, t]); }
export type HRow = { h: HKey; name: string; status: LeagueOut["status"]; excess: number; p: number; last: Period | undefined; error?: string };
export type Pool = "gold" | "stock" | "fund"; export const poolLeague = (k: Pool, h?: HKey) => (k === "gold" ? goldLeague(h) : k === "stock" ? stockLeague(h) : fundLeague(h));
/** همه افق‌ها کنار هم. p در تعداد افق‌ها ضرب شده، چون انتخاب بهترین از بین پنج افق هم خودش شانس می‌سازد */
export async function horizons(kind: "league" | Pool): Promise<HRow[]> {
  const out: HRow[] = []; for (const h of HKEYS) try { const L = kind === "league" ? await league(settings().profile, h) : await poolLeague(kind, h), m = L.metas[0]; out.push({ h, name: HORIZON[h].name, status: L.status, excess: m.excess, p: Math.min(1, m.p * HKEYS.length), last: L.periods.find((x) => x.days >= HORIZON[h].days) }); } catch (e) { out.push({ h, name: HORIZON[h].name, status: "unproven", excess: 0, p: 1, last: undefined, error: (e as Error).message }); }
  return out;
}
/** بازده n روز معاملاتی اخیر تا قیمت الان */
export function ret(h: Series | undefined, last: number, n: number): Num { if (!h || h.v.length <= n) return null; const live = status.session === null && h.d[h.d.length - 1] < M.today() && M.isOpen(), a = h.v[h.v.length - (live ? n : n + 1)]; return a > 0 ? (live ? last : h.v[h.v.length - 1]) / a - 1 : null; }
export async function optionTest(hold = 15): Promise<OptBt> {
  const m = await M.market(), o = await options(), w = new Map<string, number>(); for (const x of o) w.set(x.underlying, (w.get(x.underlying) ?? 0) + x.value); const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k]) => k), all = M.parseOptions(await M.optionRows(), new Map(m.rows.map((r) => [r.symbol, r])), RF), C = top.flatMap((u) => all.filter((x) => x.underlying === u && x.ins && x.oi > 0 && x.days_left > 0 && x.days_left <= 110 && Math.abs(Math.log(x.strike / x.spot)) < 0.4).sort((a, b) => b.oi - a.oi).slice(0, 30));
  const day = m.session ?? M.today(), h = await uaHist(), K = await M.contracts(C, day), r = await rf(); return solve<OptBt>("opt", "opt" + hold, `${day}|${K.length}`, () => [K, h, r, hold]);
}
const trust = (x: XOut | null) => (x && (x.status === "confirmed" || x.status === "risk") ? new Map(x.picks.map((p) => [p.symbol, p.votes])) : undefined);
/** دارایی‌های ثبت‌شده در سه طبقه؛ آپشن‌ها بیرون می‌مانند */
export type Vet = { liq: Liq; flow: Flow };
/** معامله‌پذیری و پول یک نماد برای سفارشی با این ارزش */
export async function vet(symbol: string, value: number, h?: Series): Promise<Vet | null> { const m = await M.market(), r = m.rows.find((x) => x.symbol === symbol); if (!r) return null; const [i, c] = await Promise.all([r.stock ? M.info(r.ins) : null, M.flows(r.ins)]), val = M.values(r.ins); return { liq: tradable(r, h, val, value, i?.float ?? null, M.isOpen()), flow: flow(r, c, h, val) }; }
/** reserve: پولی که برای آپشن کنار می‌ماند و وارد تخصیص سهام و طلا نمی‌شود */
export async function rebalance(reserve = 0) {
  const [d, g, s, f, h] = [await decision(), await gold(), await stocks(), await funds(), await holdings()], cls = new Map(f.rows.map((r) => [r.symbol, r.cls])), held: Held[] = h.rows.filter((r) => r.kind !== "option" && r.current).map((r) => ({ symbol: r.symbol, units: r.qty, price: r.current!, value: r.value!, cls: r.kind === "gold" || ["gold", "silver"].includes(cls.get(r.symbol) ?? "") ? "gold" : cls.get(r.symbol) === "fixed" ? "fix" : "eq" }));
  const own = held.length > 0 || h.cash > 0, pg = trust(await goldLeague().catch(() => null)), pe = trust(await peek<XOut>("stock-" + settings().horizon)), pf = [...(trust(await fundLeague().catch(() => null)) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0], ban = new Set<string>(), vets = new Map<string, Vet>(), out: { symbol: string; why: string }[] = [], all = { ...f.hist, ...s.hist };
  // هر خریدی که خروجش مطمئن نیست کنار می‌رود و نفر بعدی جایش می‌آید
  const run = () => moves(d.target, held, (own ? h.cash : settings().equity) - (own ? Math.min(reserve, Math.max(0, h.cash)) : reserve), { ...g, rows: g.rows.filter((r) => !ban.has(r.symbol)) }, { ...s, rows: s.rows.filter((r) => !ban.has(r.symbol)) }, { ...f, rows: f.rows.filter((r) => !ban.has(r.symbol)) }, undefined, { gold: pg, eq: pe, fund: pf }); let move = run();
  for (let k = 0; k < 6; k++) { const B = move.orders.filter((o) => o.side === "buy" && !vets.has(o.symbol)); for (const [i, v] of (await Promise.all(B.map((o) => vet(o.symbol, o.value, all[o.symbol]).catch(() => null)))).entries()) if (v) { vets.set(B[i].symbol, v); if (v.liq.ok === "no" && B[i].cls !== "fix") { ban.add(B[i].symbol); out.push({ symbol: B[i].symbol, why: v.liq.checks.find((c) => c.s === -1)?.t ?? v.liq.sum }); } } if (!B.some((o) => ban.has(o.symbol))) break; move = run(); }
  for (const o of move.orders) if (o.side === "buy" && vets.get(o.symbol)?.liq.ok === "half" && o.cls !== "fix") { o.units = Math.floor(o.units / 2); o.value = o.units * o.price; }
  return { d, own, options: h.rows.some((r) => r.kind === "option"), vets, dropped: out, move };
}
// ---------- استراتژی‌های چندپایه ----------
export const uaHist = () => once("uah", async (m) => { const o = await options(), u = new Set(o.filter((x) => x.value > 0).map((x) => x.underlying)), R = m.rows.filter((r) => u.has(r.symbol)); return M.histories(R, 700, "تاریخچه دارایی‌های پایه آپشن"); });
/** اگر آزمون قیمت واقعی اجرا شده باشد، نوع‌هایی که در آن معنادار باخته‌اند به ته فهرست می‌روند */
export async function strategies() {
  const s = await once("strat", async () => scan(await options(), await uaHist(), await rf())), t = await peek<OptBt>("opt15"), real: Record<string, { mean: number; t: number | null; n: number }> = Object.fromEntries((t?.kinds ?? []).map((k) => [k.name, k])), bad = (n: string) => Number(!!real[n] && real[n].mean < 0 && (real[n].t ?? 0) <= -2), good = (n: string) => Number(!!real[n] && real[n].mean > 0 && (real[n].t ?? 0) >= 2);
  return { ...s, real, rows: [...s.rows].sort((a, b) => bad(a.name) - bad(b.name) || good(b.name) - good(a.name)) };
}
export async function overlays() {
  const H = (await holdings()).rows.filter((r) => ["stock", "gold", "fund"].includes(r.kind) && r.side > 0), o = H.length ? await options() : [], u = new Set(o.map((x) => x.underlying)), can = H.filter((r) => u.has(r.symbol)); if (!can.length) return { rows: [], held: H.length, without: H.map((r) => r.symbol) };
  const h = await uaHist(), r = await rf(), qty = new Map<string, number>(); for (const x of can) qty.set(x.symbol, (qty.get(x.symbol) ?? 0) + x.qty);
  const rows = [...qty].flatMap(([symbol, q]) => { const s = h[symbol]; if (!s || s.v.length < 130) return []; const v = s.v, n = v.length, sd = std(v.slice(-61).map((x, i, A) => (i ? Math.log(x / A[i - 1]) : null))) || 0.02, L = [21, 63, 126].filter((l) => n > l), t = mean(L.map((l) => Math.max(-2, Math.min(2, (Math.log(v[n - 1] / v[n - 1 - l]) - (Math.log(1 + r) * l) / 245) / (sd * Math.sqrt(l)))) / 2))!; return [{ symbol, qty: q, trend: t, list: overlay(symbol, q, o, s, r, t) }]; });
  return { rows, held: H.length, without: H.filter((x) => !u.has(x.symbol)).map((x) => x.symbol) };
}

// ---------- میز آپشن ----------
/** جهت هر دارایی پایه: روند چندافقی، قدرت خریدار حقیقی و پول پنج روز اخیر */
async function tilts(o: Opt[], hist: Record<string, Series>): Promise<Record<string, Tilt>> {
  const m = await M.market(), w = new Map<string, number>(); for (const x of o) w.set(x.underlying, (w.get(x.underlying) ?? 0) + x.value); const top = new Set([...w].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k]) => k)), out: Record<string, Tilt> = {}, rr = await rf();
  await Promise.all([...w.keys()].map(async (u) => { const h = hist[u], r = m.rows.find((x) => x.symbol === u); if (!h || !r) return; const tr = trendOf(h, rr), F = top.has(u) ? flow(r, await M.flows(r.ins), h, M.values(r.ins)) : null, pw = F?.power5 ?? F?.power ?? null, a = pw ? clip(Math.log2(pw) / 1.2, -1, 1) : 0, b = F?.pct5 != null ? clip(F.pct5 / 0.12, -1, 1) : 0, why = [tr > 0.25 ? "روند چندافقی مثبت" : tr < -0.25 ? "روند چندافقی منفی" : "روند خنثی"]; if (F && F.pct5 !== null) why.push(F.name); if (pw) why.push(`قدرت خریدار ${pw.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}`); out[u] = { t: clip(0.65 * tr + 0.2 * a + 0.15 * b, -1, 1), trend: tr, flow: F?.pct5 ?? null, power: pw, why }; })); return out;
}
export const optDesk = () => once("odesk" + JSON.stringify([settings().equity, settings().wild, settings().risk]), async (m): Promise<DeskOut> => { const z = settings(), o = await options(), h = await uaHist(), H = await holdings(), eq = H.rows.length || H.cash ? H.total : z.equity; return work<DeskOut>("desk", [o, h, await tilts(o, h), { equity: eq, risk: z.risk, wild: z.wild, rf: await rf(), closed: m.session !== null || !M.isOpen() } satisfies Parameters<typeof runDesk>[3]]); });
export async function deskView() { const d = await optDesk(), t = await peek<OptBt>("opt15"); return { ...d, status: t?.status ?? "none", ideas: d.ideas.map((x) => ({ ...x, v: optVerdict(x, t?.status ?? "none") })) }; }
/** ثبت یک ایده آپشن که در برنامه امروز نیست */
export async function fillIdea(x: Idea): Promise<string | null> { const p = await plan(), m = await M.market(), g = m.rows.find((r) => r.symbol === x.underlying), c = g?.stock ? "stock" : g && classify(g.symbol, g.name) === "gold" ? "gold" : "fund", h = (await uaHist())[x.underlying]; const i = p.items.find((q) => q.idea?.id === x.id) ?? ideaItem(x, daily(h), c, "none"); if (fillOf(p, i)) throw new Error("این پیشنهاد قبلاً در سبدت ثبت شده."); return fill(p, i); }
/** سهم آپشن در برنامه: درآمدی و جهت‌دار تا ۲۰٪ سرمایه، پرریسک فقط از بودجه خودش */
function forPlan(I: Idea[], equity: number, wild: number, half: boolean): Idea[] {
  const out: Idea[] = []; let left = 0.2 * equity, w = wild; for (const [g, n] of [["income", 2], ["swing", 2], ["wild", 3]] as const) for (const x of I.filter((y, i, A) => y.group === g && y.go && (g !== "wild" || A.findIndex((q) => q.group === g && q.go && q.underlying === y.underlying) === i)).slice(0, n)) { const one = x.capital / x.units, k = Math.min(Math.max(1, half && g !== "wild" ? Math.floor(x.units / 2) : x.units), Math.floor((g === "wild" ? w : left) / one)); if (k < 1) continue; if (g === "wild") w -= k * one; else left -= k * one; const q = k / x.units; out.push({ ...x, units: k, capital: x.capital * q, maxLoss: x.maxLoss * q, maxProfit: x.maxProfit === null ? null : x.maxProfit * q, curve: x.curve.map(([a, b, c]) => [a, b * q, c * q]), greeks: x.greeks && { delta: x.greeks.delta * q, gamma: x.greeks.gamma * q, theta: x.greeks.theta * q, vega: x.greeks.vega * q } }); } return out;
}
export async function goal(): Promise<Goal | null> { const z = settings(), L = await league(), c = L.curve, core: number[] = []; for (let i = 21; i < c.length; i += 5) core.push(c[i][1] / c[i - 21][1] - 1); const W = (await optDesk().catch(() => null))?.ideas.filter((x) => x.wild && x.go).slice(0, 3).map((x) => x.wild!.q) ?? []; return goalSim(core, W, W.length ? Math.min(0.5, z.wild / z.equity) : 0, z.goal); }
export async function exitTest(): Promise<ExitOut> { const m = await M.market(); await stocks(); const R = pickUniverse(m.rows).slice(0, 80), h = await M.histories(R, 1200, "تاریخچه پنج‌ساله سهم‌ها"), last = R.map((r) => h[r.symbol]?.d.at(-1) ?? "").sort().pop() ?? ""; if (R.filter((r) => (h[r.symbol]?.v.length ?? 0) > 260).length < 20) throw new Error("تاریخچه کافی از بورس نرسید؛ کمی بعد دوباره بزن"); return solve<ExitOut>("exits", "exits", last, () => [Object.fromEntries(R.filter((r) => h[r.symbol]).map((r) => [r.symbol, h[r.symbol]])), 0.0125 + 0.003]); }
export type Dossier = { symbol: string; name: string; row: import("../engine/types").Row; h: Series; val: number[]; liq: Liq; flow: Flow; lv: Smart; trend: number; v: Verdict };
export async function dossier(symbol: string, value = settings().equity * 0.05): Promise<Dossier> {
  const m = await M.market(), row = m.rows.find((x) => x.symbol === symbol); if (!row) throw new Error("این نماد در تابلوی امروز پیدا نشد"); const h = { ...(await funds()).hist, ...(await stocks()).hist }[symbol] ?? (await M.histories([row], 300, "تاریخچه " + symbol))[symbol]; if (!h) throw new Error("تاریخچه این نماد نرسید"); const x = await vet(symbol, value, h), rr = await rf(), trend = trendOf(h, rr), lv = smart(h, row.last, daily(h), rr); return { symbol, name: row.name, row, h, val: M.values(row.ins), liq: x!.liq, flow: x!.flow, lv, trend, v: stockVerdict({ symbol, trend, pros: [], liq: x!.liq, flow: x!.flow, lv, ev: "none" }) };
}

// ---------- دارایی من ----------
export const positions = () => lsGet<Position[]>("positions", []); const savePos = (p: Position[]) => lsSet("positions", p);
export const cash = (v?: number) => { if (v !== undefined) { if (!Number.isFinite(v)) throw new Error("مبلغ نقد نامعتبر است"); lsSet("cash", v); } return lsGet("cash", 0); };
const fee = (k: string, side: number, cls?: string) => (k === "option" ? 0.001 : k === "fund" && cls ? fundFee(cls, settings().fee)[side > 0 ? "buy" : "sell"] : FEES[k === "stock" ? "stock" : "etf"][side > 0 ? "buy" : "sell"]), feeOf = (k: string, c: string | undefined, side: number) => fee(k, side, c);
export function addPosition(d: { symbol: string; kind: Position["kind"]; side: 1 | -1; qty: number; price: number; stop: Num; target: Num; note: string; use_cash: boolean; t1?: number }) {
  const symbol = M.norm(d.symbol); if (!symbol || !(d.qty > 0) || !(d.price > 0)) throw new Error("نماد، تعداد و قیمت را کامل و مثبت وارد کن"); if (d.side < 0 && d.kind !== "option") throw new Error("فروش بدون دارایی فقط برای آپشن ثبت می‌شود");
  const size = d.kind === "option" ? 1000 : 1, all = positions(); savePos([...all, { id: Date.now(), symbol, kind: d.kind, side: d.side, qty: d.qty, size, price: d.price, opened: M.today(), stop: d.stop, target: d.target, ...(d.t1 ? { t1: d.t1 } : {}), note: d.note.slice(0, 300), status: "open" }]); if (d.use_cash) cash(cash() - d.side * d.qty * size * d.price * (1 + d.side * fee(d.kind, d.side)));
}
export const editPosition = (id: number, d: Partial<Pick<Position, "stop" | "target" | "qty" | "price">>) => savePos(positions().map((p) => (p.id === id ? { ...p, ...d } : p)));
export function closePosition(id: number, price: number) { const p = positions().find((x) => x.id === id); if (!p || !(price >= 0)) throw new Error("قیمت نامعتبر است"); const s = -p.side; savePos(positions().map((x) => (x.id === id ? { ...x, status: "closed", close_price: price, closed: M.today() } : x))); cash(cash() - s * p.qty * p.size * price * (1 + s * fee(p.kind, s, p.cls))); }
export const deletePosition = (id: number) => savePos(positions().filter((x) => x.id !== id));
export const backup = () => JSON.stringify({ app: "parsis", v: 1, at: new Date().toISOString(), fills: fills(), positions: positions(), cash: cash(), equity: settings().equity, risk: settings().risk, fwd: lsGet("fwd", null) });
export function restore(t: string) { const j = JSON.parse(t); if (j.app !== "parsis" || !Array.isArray(j.positions)) throw new Error("این فایل پشتیبان پارسیس نیست"); savePos(j.positions); if (j.fwd?.v === 1 && Array.isArray(j.fwd.L)) lsSet("fwd", j.fwd); lsSet("fills", Array.isArray(j.fills) ? j.fills : []); cash(Number(j.cash) || 0); lsSet("settings", { ...settings(), equity: Number(j.equity) || 1e10, risk: Number(j.risk) || 0.01 }); }

// ---------- تیک «انجام دادم» ----------
export const fills = () => lsGet<Fill[]>("fills", []);
/** رادار و مشاور سررسید این‌ها را می‌نویسند تا نگهبان ابری هم وقتی اپ بسته است ببیند */
/** سطح‌های استراتژی خودم: ورود به محدوده و هدف اول معامله‌های باز */
const zoneLevels = (Z: Level[] = []): Level[] => [...Z, ...positions().filter((p) => p.status === "open" && p.t1 && (p.stop ?? 0) < p.price).map((p): Level => ({ id: `zt:${p.id}`, s: p.symbol, dn: null, dnL: "", up: p.t1!, upL: "هدف اول (چیزی نفروش؛ حد ضرر را به سربه‌سر بیاور)", in: null, inL: "", near: 0.01, from: 540, till: 750 }))];
export const setExtra = async (e: Extra): Promise<void> => { await kvSet("extra", { ...(await kvGet<Extra>("extra")), ...e }); };
const send = async (p: Plan) => { const e = (await kvGet<Extra>("extra")) ?? {}, b = toSync(now(p)), { zones: Z, ...rest } = e; return sync({ ...b, ...rest, levels: [...b.levels, ...zoneLevels(Z)], body: e.pulse ? `${e.pulse}\n${b.body}` : b.body }); };
export const resend = async (): Promise<void> => { const c = await kvGet<Saved>("plan:cur"); if (c) await send(c.plan).catch(() => undefined); };
const now = (p: Plan): Plan => ({ ...p, levels: levelsNow(p.levels, p.at, fills(), positions()) });
/** بعد از ثبت یا ویرایش خودم، برنامه امروز همان می‌ماند و از نو ساخته نمی‌شود؛ فقط هشدارها به‌روز می‌شوند */
async function keepPlan() { const c = await kvGet<Saved>("plan:cur"); if (!c) return; await kvSet("plan:cur", { ...c, stamp: planStamp() }); void send(c.plan).catch(() => undefined); }
export const fillOf = (p: Plan, i: PItem) => fills().find((x) => x.plan === p.at && x.item === i.id);
export const restFills = (p: Plan) => fills().filter((x) => x.day === M.today() && x.plan !== p.at);
/** پیش‌فرض: قیمت همین لحظه؛ بعد قابل ویرایش است */
export async function fill(p: Plan, i: PItem): Promise<string | null> {
  if (fillOf(p, i)) return null; const m = await M.market().catch(() => null), last = m?.rows.find((r) => r.symbol === i.symbol)?.last, L = linesOf(i, last), all = positions(); let msg: string | null = null, c = cash();
  if (!all.length && c === 0) { c = settings().equity; msg = `نقد اولیه سبد ${c.toLocaleString("fa-IR")} ریال (سرمایه تنظیمات) گرفته شد. اگر درست نیست، در «دارایی من»، «نقد» عوضش کن.`; }
  const r = apply({ P: all, cash: c }, L, feeOf, M.today(), i.stop, i.target, i.title), ins = p.levels.find((l) => l.id === i.id)?.ins, up = i.side === 1, guard = i.act === "option" && i.side && i.stop !== null && i.target !== null ? { symbol: i.symbol, ins, dn: up ? i.stop : i.target, up: up ? i.target : i.stop, short: !up, near: i.near } : undefined;
  commit(r.b, [...fills(), { id: Math.max(Date.now(), ...fills().map((x) => x.id + 1)), day: M.today(), plan: p.at, item: i.id, act: i.act, title: i.title, lines: L, before: r.before, after: r.after, cash: r.cash, stop: i.stop, target: i.target, near: i.near, ins, guard }]); await keepPlan();
  return msg ?? (r.b.cash < -1 ? "نقد سبد منفی شد؛ مقدار نقد واقعی‌ات را در «دارایی من» درست کن." : null);
}
const commit = (b: { P: Position[]; cash: number }, F: Fill[]) => { savePos(b.P); cash(b.cash); lsSet("fills", F.slice(-400)); };
export async function editFill(id: number, v: { qty: number; price: number }[]): Promise<void> { const F = fills(), x = F.find((q) => q.id === id); if (!x) throw new Error("این ثبت پیدا نشد."); const L = x.lines.map((l, k): FLine => ({ ...l, qty: v[k].qty, price: v[k].price })), cur = positions().find((p) => p.id === x.after[0]?.id), r = apply(undo({ P: positions(), cash: cash() }, x), L, feeOf, x.day, cur?.stop ?? x.stop, cur?.target ?? x.target, x.title); commit(r.b, F.map((q) => (q.id === id ? { ...x, lines: L, before: r.before, after: r.after, cash: r.cash } : q))); await keepPlan(); }
export async function dropFill(id: number): Promise<void> { const x = fills().find((q) => q.id === id); if (!x) return; commit(undo({ P: positions(), cash: cash() }, x), fills().filter((q) => q.id !== id)); await keepPlan(); }
/** ویرایش از «دارایی من»: اگر از تیک آمده، نقد هم اصلاح می‌شود */
export const fromFill = (posId: number) => fills().find((x) => x.act !== "sell" && x.after.some((a) => a.id === posId));
export async function editHold(id: number, d: Partial<Pick<Position, "stop" | "target" | "qty" | "price">>): Promise<void> { editPosition(id, d); await keepPlan(); }
export const closed = () => positions().filter((p) => p.status === "closed").map((p) => ({ ...p, pnl: realized(p, feeOf) })).sort((a, b) => ((a.closed ?? "") < (b.closed ?? "") ? 1 : -1));

export type Hold = Position & { name?: string; current: Num; value: Num; pnl: Num; pnl_pct: Num; weight: Num; days_left?: number; itm?: boolean };
export async function holdings() {
  const P = positions().filter((p) => p.status === "open"), m = P.length ? await M.market() : null, q = new Map(m?.rows.map((r) => [r.symbol, r])), O = P.some((p) => p.kind === "option") ? new Map((await options().catch(() => [] as Opt[])).map((o) => [o.symbol, o])) : new Map<string, Opt>(); let total = cash();
  const rows: Hold[] = P.map((p) => { const o = O.get(p.symbol), r = q.get(p.symbol), cur = p.kind === "option" ? (o ? (p.side > 0 ? o.bid : o.ask) ?? o.premium : null) : r?.last ?? null, k = p.qty * p.size, value = cur === null ? null : p.side * k * cur, pnl = cur === null ? null : p.side * k * (cur - p.price) - k * p.price * fee(p.kind, p.side, p.cls); total += value ?? 0; return { ...p, name: r?.name, current: cur, value, pnl, pnl_pct: pnl === null ? null : pnl / (k * p.price), weight: null, days_left: o?.days_left, itm: o ? (o.kind === "call") === o.spot > o.strike : undefined }; });
  for (const r of rows) r.weight = r.value !== null && total ? r.value / total : null; return { rows, cash: cash(), total, pnl: rows.reduce((s, r) => s + (r.pnl ?? 0), 0), missing: rows.filter((r) => r.current === null).map((r) => r.symbol) };
}
export type Holdings = Awaited<ReturnType<typeof holdings>>;

// ---------- کارهای امروز ----------
export type Action = { level: "act" | "watch" | "info"; kind: string; title: string; body: string }; const f0 = (x: number) => Math.round(x).toLocaleString("en-US"), p2 = (x: number) => `${(x * 100).toFixed(2)}%`;
export function actions(g: Gold, s: Stocks, h: Holdings, bt: BT): Action[] {
  const out: Action[] = [], mine = h.rows.filter((r) => r.kind === "gold").map((r) => r.symbol), good = bt.ready && bt.status === "confirmed", S = new Map(s.rows.map((r) => [r.symbol, r]));
  if (mine.length) for (const w of switches(g.rows, g.phi, mine)) if (w.go) out.push({ level: good ? "act" : "watch", kind: "gold", title: w.text, body: `${w.from} نسبت به عادتش ${p2(w.gap)} گران‌تر از ${w.to} است. سود انتظاری ${p2(w.gain)}، هزینه ${p2(w.cost)}، خالص ${p2(w.net)}.${good ? "" : " آزمون تاریخی این قاعده مزیت قطعی نشان نداده است."}` });
  for (const r of h.rows) {
    if (r.kind === "option" && r.days_left !== undefined && r.days_left <= 5) out.push({ level: "act", kind: "expiry", title: `${r.symbol}: ${r.days_left} روز تا سررسید`, body: (r.itm ? "در سود است؛ برای اعمال یا بستن تصمیم بگیر" : "در زیان است؛ اگر رها شود صفر می‌شود") + (r.side < 0 ? " (موقعیت فروش: وجه تضمین و تحویل را آماده کن)." : ".") });
    if (r.current === null) continue;
    if (r.stop && r.side > 0 && r.current <= r.stop) out.push({ level: "act", kind: "stop", title: `${r.symbol} به حد ضرر رسید`, body: `قیمت ${f0(r.current)}، حد ضرر ${f0(r.stop)}.` }); else if (r.target && r.side > 0 && r.current >= r.target) out.push({ level: "act", kind: "target", title: `${r.symbol} به هدف رسید`, body: `قیمت ${f0(r.current)}، هدف ${f0(r.target)}. نقد کردن بخشی یا بالا بردن حد ضرر.` });
    const x = r.kind === "stock" ? S.get(r.symbol) : undefined; if (x?.state === "پرهیز") out.push({ level: "watch", kind: "weak", title: `${r.symbol} در وضعیت «پرهیز» است`, body: x.blocks.filter((b) => b.v === -1).map((b) => b.why).join("؛ ") + "." }); if (r.kind === "stock" && (r.weight ?? 0) > 0.25) out.push({ level: "watch", kind: "weight", title: `${r.symbol} ${(r.weight! * 100).toFixed(0)}% کل دارایی است`, body: "وزن یک سهم از ۲۵٪ بیشتر شده." });
  }
  const own = new Set(h.rows.map((r) => r.symbol)); for (const x of s.rows.filter((r) => r.state === "قابل خرید" && !own.has(r.symbol)).slice(0, 5)) out.push({ level: "info", kind: "buy", title: `قابل بررسی برای خرید: ${x.symbol}`, body: `${x.blocks.filter((b) => b.v === 1).map((b) => b.why).join("؛ ")}. ورود ${f0(x.plan.entry)}، حد ضرر ${f0(x.plan.stop)}، هدف ${f0(x.plan.target)}.` });
  if (!mine.length) for (const r of g.rows.filter((r) => r.verdict === "مقصد خوب").slice(0, 2)) out.push({ level: "info", kind: "goldbuy", title: `اگر طلا می‌خری: ${r.symbol}`, body: r.why.join("؛ ") + "." });
  if (h.missing.length) out.push({ level: "watch", kind: "missing", title: "قیمت بعضی دارایی‌ها پیدا نشد", body: h.missing.join("، ") }); const o = { act: 0, watch: 1, info: 2 }; return out.sort((a, b) => o[a.level] - o[b.level]);
}
// ---------- کارنامه رو به جلو (فقط روزهایی که اپ بعد از شروع بازار باز شده) ----------
type Call = { s: Record<string, [number, string]>; g: Record<string, [number, string]> };
export async function scorecard(g: Gold, s: Stocks) {
  const C = (await kvGet<Record<string, Call>>("calls")) ?? {}, d = M.today(); if (M.isOpen() && !C[d] && s.rows.length > 20) { C[d] = { s: Object.fromEntries(s.rows.map((r) => [r.symbol, [r.last, r.state]])), g: Object.fromEntries(g.rows.map((r) => [r.symbol, [r.price, r.verdict]])) }; await kvSet("calls", C); }
  const days = Object.keys(C).sort(), one = (k: "s" | "g", good: string, H: number) => { const ex: number[] = []; for (let i = 0; i + H < days.length; i++) { const a = C[days[i]][k], b = C[days[i + H]][k], r = Object.keys(a).filter((x) => b[x] && a[x][0] > 0).map((x) => [b[x][0] / a[x][0] - 1, a[x][1]] as const), w = r.filter((x) => x[1] === good); if (w.length && r.length >= 5) ex.push(mean(w.map((x) => x[0]))! - mean(r.map((x) => x[0]))!); } const n = Math.floor(ex.length / H), sd = std(ex); return { n: ex.length, independent: n, mean: mean(ex), t: n >= 5 && sd ? mean(ex)! / (sd / Math.sqrt(n)) : null }; };
  return { days: days.length, since: days[0] ?? null, stock: { 5: one("s", "قابل خرید", 5), 20: one("s", "قابل خرید", 20) }, gold: { 5: one("g", "مقصد خوب", 5), 20: one("g", "مقصد خوب", 20) } };
}
export async function todayView() { const [g, s] = [await gold(), await stocks()], [h, bt, sc] = [await holdings(), await goldBacktest(1), await scorecard(g, s)]; return { actions: actions(g, s, h, bt), holdings: h, market: s.market, pending: s.pending, scorecard: sc }; }
export const isLev = (s: string) => LEVERAGED.has(s);

// ---------- برنامه روز ----------
type Saved = { stamp: string; plan: Plan };
const planStamp = () => { const { day, min } = tehran(), z = settings(), P = positions().filter((p) => p.status === "open"); return JSON.stringify([4, planDay(day, min), P.map((p) => [p.id, p.qty, p.stop, p.target]), cash(), z.equity, z.risk, z.profile, z.horizon, z.fee, z.wild]); };
let building: Promise<Plan> | null = null;
/** برنامه هر روز یک بار ساخته می‌شود و تا آخر آن روز ثابت می‌ماند، مگر دارایی یا تنظیمات عوض شود یا خودت تازه‌اش کنی */
export async function plan(force = false): Promise<Plan> {
  const c = await kvGet<Saved>("plan:cur"); if (!force && c?.stamp === planStamp()) { void send(c.plan).catch(() => undefined); return c.plan; }
  return (building ??= makeToday().finally(() => { building = null; }));
}
async function makeToday(): Promise<Plan> {
  const notes: string[] = [], safe = async <T,>(f: () => Promise<T>, name: string): Promise<T | null> => { try { return await f(); } catch { notes.push(`${name} این بار حساب نشد.`); return null; } };
  const [m, g, s, f, h, z] = [await M.market(), await gold(), await stocks(), await funds(), await holdings(), settings()], od = await optDesk().catch(() => null), eq0 = h.rows.length || h.cash ? h.total : settings().equity, ot = await peek<OptBt>("opt15"), ideas = od ? forPlan(od.ideas, eq0, settings().wild, ot?.status === "rejected") : [], need = ideas.reduce((q, x) => q + x.capital, 0), mv = await rebalance(need), rows = new Map(m.rows.map((r) => [r.symbol, r])), fc = new Map(f.rows.map((r) => [r.symbol, r.cls]));
  const bt = await safe(() => goldBacktest(1), "آزمون چرخش طلا"), H = await safe(hop, "چرخش درآمد ثابت"), fl = await safe(() => fundLeague(), "لیگ صندوق‌های سهامی"), rr = await rf(), fh = H ? await fixedHist() : {};
  const pos_ = h.rows.filter((r) => r.kind !== "option"), mine = [...new Set(pos_.map((r) => r.symbol))], cls = (x: string): PItem["kind"] => (rows.get(x)?.stock ? "stock" : g.rows.some((r) => r.symbol === x) || fc.get(x) === "silver" ? "gold" : fc.get(x) === "fixed" ? "fixed" : "fund"), hist = { ...f.hist, ...s.hist }, extra = mine.filter((x) => !hist[x] && rows.has(x)); if (extra.length) Object.assign(hist, await M.histories(extra.map((x) => rows.get(x)!), 300, "تاریخچه دارایی‌ها").catch(() => ({})));
  const eqf = pos_.filter((r) => r.current && ["equity", "sector", "index"].includes(fc.get(r.symbol) ?? "")).map((r) => ({ symbol: r.symbol, units: r.qty, price: r.current! })), day = tehran(), above = s.market?.above_ma50 ?? null, reg = regime(mv.d.eq, above);
  const p = makePlan({ day: planDay(day.day, day.min), at: Date.now(), regime: reg, equity: mv.own ? h.total : z.equity, risk: z.risk, cash: h.cash, total: h.total, own: mv.own, move: mv.move, moveEv: mv.d.league.status, hist, cls, ins: (x) => rows.get(x)?.ins, positions: pos_.map((r) => ({ id: r.id, symbol: r.symbol, kind: r.kind, side: r.side, qty: r.qty, price: r.price, current: r.current, stop: r.stop, target: r.target })), gold: mine.some((x) => cls(x) === "gold") ? switches(g.rows, g.phi, mine.filter((x) => cls(x) === "gold")) : [], goldEv: bt?.ready ? bt.status : "none", hop: H, hopMoves: H ? hopMoves(fh, mine.filter((x) => cls(x) === "fixed"), z.fee) : [], turns: fl ? fundTurns(eqf, fl.picks, (x) => rows.get(x)?.last ?? null, fl.metas[0].excess, TRUST[fl.status], HORIZON[z.horizon].days, turnCost(), fl.status) : [], ideas, stratEv: ot?.status ?? "none", smart: (x, ref) => (hist[x] ? smart(hist[x], ref, daily(hist[x]), rr) : null), price: (x) => rows.get(x)?.last ?? null, notes });
  if (!od) notes.push("زنجیره آپشن این بار نرسید؛ بازسازی را بزن."); else if (!ideas.length) notes.push(`از ${od.tried.toLocaleString("fa-IR")} ترکیب آپشن، امروز هیچ‌کدام هم سود انتظاری مثبت و هم خروج مطمئن نداشت. نزدیک‌ترین‌ها در تب آپشن هستند.`); if (mv.own && need > h.cash) notes.push(`برای آپشن‌ها ${Math.round(need - Math.max(0, h.cash)).toLocaleString("fa-IR")} ریال بیشتر از نقد فعلی لازم است؛ از درآمد ثابت آزاد کن یا فقط بخشی را بخر.`); if (od?.closed && ideas.length) notes.push("قیمت آپشن‌ها از آخرین جلسه است؛ صبح قبل از خرید، قیمت را با سقف نوشته‌شده مقایسه کن.");
  for (const q of mv.dropped.slice(0, 4)) notes.push(`${q.symbol} کنار گذاشته شد: ${q.why}.`);
  // وقفه بلند پیش رو: خروج ممکن نیست و ارزش زمانی آپشن خریده‌شده می‌سوزد
  const br = breaks(p.day, 9).find((b) => b.days >= 4); if (br) notes.unshift(`بازار از ${faDate(br.from)} تا ${faDate(br.to)}، ${br.days.toLocaleString("fa-IR")} روز، بسته است${br.names.length ? ` (${br.names.join("، ")})` : ""}. آخرین فرصت معامله ${faDate(br.last)} است؛ آپشن خریده‌شده در این مدت ارزش زمانی از دست می‌دهد.`);
  p.notes = notes;
  for (const i of p.items) { if (i.idea) { i.v = optVerdict(i.idea, ot?.status ?? "none"); i.why = i.v.sum; continue; } if (i.kind === "fixed") continue; const x = mv.vets.get(i.symbol) ?? (await vet(i.symbol, i.value, hist[i.symbol]).catch(() => null)); if (x) { i.liq = x.liq; i.flow = x.flow; if (i.act === "buy") i.v = stockVerdict({ symbol: i.symbol, trend: hist[i.symbol] ? trendOf(hist[i.symbol], rr) : 0, pros: [i.why], liq: x.liq, flow: x.flow, lv: i.smart ?? null, ev: i.ev }); } }
  await kvSet("plan:cur", { stamp: planStamp(), plan: p } satisfies Saved);
  // ثبت برای کارنامه: فقط خریدهایی که حد ضرر و هدف دارند، هر نماد یک بار در روز، بدون پاک شدن
  const R = (await kvGet<Rec[]>("plans")) ?? [], seen = new Set(R.map((x) => x.day + x.s)); for (const i of p.items) if (i.act === "buy" && i.stop && i.target && !seen.has(p.day + i.symbol)) R.push({ day: p.day, s: i.symbol, stop: i.stop / i.ref - 1, target: i.target / i.ref - 1, hold: i.hold, ev: i.ev }); await kvSet("plans", R.slice(-600));
  void send(p).catch(() => undefined); return p;
}
export async function planRecord(): Promise<Done[]> { const R = (await kvGet<Rec[]>("plans")) ?? []; if (!R.length) return []; const h = { ...(await funds()).hist, ...(await stocks()).hist }, today = M.today(); return R.filter((r) => r.day < today).map((r) => outcome(r, h[r.s])).filter((x): x is Done => !!x).reverse(); }

// ---------- پایش زنده داخل اپ ----------
export const watch = { at: 0, count: 0, error: false };
export async function watchTick(): Promise<Ev[]> {
  const t = tehran(), c = await kvGet<Saved>("plan:cur"); if (isOff(t.day)) return []; const L = [...(c ? now(c.plan).levels.filter((l) => c.plan.day === t.day || l.id.startsWith("pos:")) : []), ...zoneLevels((await kvGet<Extra>("extra"))?.zones)].filter((l) => t.min >= l.from && t.min <= l.till); watch.count = L.length; if (!L.length) return [];
  let q: Map<string, number>; try { q = await M.quotes(L.map((l) => ({ s: l.s, ins: l.ins }))); watch.at = Date.now(); watch.error = false; } catch { watch.error = true; return []; }
  const S = lsGet<{ d: string; k: string[] }>("sent", { d: "", k: [] }), sent = new Set(S.d === t.day ? S.k : []), out = L.flatMap((l) => fresh(check(l, q.get(l.s) ?? 0, t.min), sent)); if (out.length) { lsSet("sent", { d: t.day, k: [...sent] });
    // اگر پایش ابری وصل است اعلان گوشی را همان می‌فرستد؛ اینجا فقط داخل اپ نشان می‌دهیم تا دوبار نیاید
    if (!cloud().token && !follow() && "Notification" in window && Notification.permission === "granted") { const r = await navigator.serviceWorker?.ready; for (const e of out) await r?.showNotification(e.title, { body: e.body, tag: e.key, icon: "icon-192.png", dir: "rtl", lang: "fa" }).catch(() => undefined); } navigator.vibrate?.(out.some((e) => e.urgent) ? [300, 100, 300] : 120); }
  return out;
}
/** حد ضرر و هدف پیشنهادی روی دارایی‌ها ثبت می‌شود، بدون ساختن دوباره کل برنامه */
export async function acceptGuards(): Promise<void> { const c = await kvGet<Saved>("plan:cur"); if (!c) return; for (const g of c.plan.guards) editPosition(g.id, { stop: g.stop, target: g.target }); await kvSet("plan:cur", { stamp: planStamp(), plan: { ...c.plan, guards: c.plan.guards.map((g) => ({ ...g, old: g.stop, note: "ثبت شد" })) } }); }
