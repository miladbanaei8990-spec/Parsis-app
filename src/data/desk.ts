// هماهنگ‌کننده: داده زنده ⇒ موتورها ⇒ صفحه‌ها. نتیجه‌ها تا تازه شدن بازار نگه داشته می‌شوند.
import { BT, Gold, Funds, TapeDay, allFunds, classify, deviations, goldTable, liqOf, simulate, switches, tape } from "../engine/funds";
import { Num, Series, panel, pos, mean, std } from "../engine/math";
import { carry, putsFor } from "../engine/options";
import { Args, Port, build } from "../engine/portfolio";
import { FEES, LEVERAGED } from "../engine/rules";
import { Stocks, pickUniverse, screen } from "../engine/stocks";
import type { Opt, Position } from "../engine/types";
import { kvGet, kvSet, lsGet, lsSet, settings } from "./db";
import * as M from "./market";

export const RF = 0.3; const memo = new Map<string, { at: number; v: unknown }>();
async function once<T>(k: string, f: (m: M.Market) => Promise<T>): Promise<T> { const m = await M.market(), c = memo.get(k); if (c && c.at === m.at) return c.v as T; const v = await f(m); memo.set(k, { at: m.at, v }); return v; }
export const refresh = async () => { await M.market(true); };

// ---------- طلا ----------
const goldRows = (m: M.Market) => m.rows.filter((r) => r.nav && classify(r.symbol, r.name) === "gold");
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
  const S = m.rows.filter((r) => r.stock && (r.mcap ?? 0) > 0), known = S.filter((r) => liqOf(r) >= 3e10).length >= 60, cand = known ? pickUniverse(m.rows) : S.sort((a, b) => b.mcap! - a.mcap!).slice(0, 160), [ew, hist] = await Promise.all([M.index("ew"), M.histories(cand, 300, "تاریخچه سهم‌های پرمعامله")]); await M.fillSession(m, cand);
  const u = pickUniverse(m.rows); await M.fillFlow(m, u, "حقیقی و حقوقی سهم‌ها"); const s = settings(), r = screen(m.rows, hist, ew, s.equity, s.risk); return { ...r, hist, pending: u.filter((x) => !hist[x.symbol]).length };
});
const rf = async () => { try { return (await funds()).market_rf ?? RF; } catch { return RF; } };
export const options = () => once("options", async (m): Promise<Opt[]> => M.chain(m, RF));
export const optionCarry = async () => carry(await options(), await rf());
export async function insurable() { const o = await options(), v: Record<string, number> = {}; for (const x of o) if (x.kind === "put") v[x.underlying] = (v[x.underlying] ?? 0) + x.value; return Object.entries(v).sort((a, b) => b[1] - a[1]).map(([k]) => k); }
export const insure = async (s: string) => putsFor(await options(), s).slice(0, 25);
export async function portfolio(a: Args): Promise<Port> {
  const [st, gd, fn, ix, op] = [await stocks(), await gold(), await funds(), await M.index("total"), a.insurance === "put" || a.insurance === "collar" ? await options().catch(() => null) : null], all = { ...fn.hist, ...st.hist }, keep: Record<string, Series> = {}; for (const [k, h] of Object.entries(all)) if (h.v.length > 60) keep[k] = h; return build(a, st, gd, fn, op, keep, ix, RF);
}

// ---------- دارایی من ----------
export const positions = () => lsGet<Position[]>("positions", []); const savePos = (p: Position[]) => lsSet("positions", p);
export const cash = (v?: number) => { if (v !== undefined) { if (!Number.isFinite(v)) throw new Error("مبلغ نقد نامعتبر است"); lsSet("cash", v); } return lsGet("cash", 0); };
const fee = (k: Position["kind"], side: number) => (k === "option" ? 0.001 : FEES[k === "stock" ? "stock" : "etf"][side > 0 ? "buy" : "sell"]);
export function addPosition(d: { symbol: string; kind: Position["kind"]; side: 1 | -1; qty: number; price: number; stop: Num; target: Num; note: string; use_cash: boolean }) {
  const symbol = M.norm(d.symbol); if (!symbol || !(d.qty > 0) || !(d.price > 0)) throw new Error("نماد، تعداد و قیمت را کامل و مثبت وارد کن"); if (d.side < 0 && d.kind !== "option") throw new Error("فروش بدون دارایی فقط برای آپشن ثبت می‌شود");
  const size = d.kind === "option" ? 1000 : 1, all = positions(); savePos([...all, { id: Date.now(), symbol, kind: d.kind, side: d.side, qty: d.qty, size, price: d.price, opened: M.today(), stop: d.stop, target: d.target, note: d.note.slice(0, 300), status: "open" }]); if (d.use_cash) cash(cash() - d.side * d.qty * size * d.price * (1 + d.side * fee(d.kind, d.side)));
}
export const editPosition = (id: number, d: Partial<Pick<Position, "stop" | "target">>) => savePos(positions().map((p) => (p.id === id ? { ...p, ...d } : p)));
export function closePosition(id: number, price: number) { const p = positions().find((x) => x.id === id); if (!p || !(price >= 0)) throw new Error("قیمت نامعتبر است"); const s = -p.side; savePos(positions().map((x) => (x.id === id ? { ...x, status: "closed", close_price: price, closed: M.today() } : x))); cash(cash() - s * p.qty * p.size * price * (1 + s * fee(p.kind, s))); }
export const deletePosition = (id: number) => savePos(positions().filter((x) => x.id !== id));
export const backup = () => JSON.stringify({ app: "parsis", v: 1, at: new Date().toISOString(), positions: positions(), cash: cash(), equity: settings().equity, risk: settings().risk });
export function restore(t: string) { const j = JSON.parse(t); if (j.app !== "parsis" || !Array.isArray(j.positions)) throw new Error("این فایل پشتیبان پارسیس نیست"); savePos(j.positions); cash(Number(j.cash) || 0); lsSet("settings", { ...settings(), equity: Number(j.equity) || 1e10, risk: Number(j.risk) || 0.01 }); }

export type Hold = Position & { name?: string; current: Num; value: Num; pnl: Num; pnl_pct: Num; weight: Num; days_left?: number; itm?: boolean };
export async function holdings() {
  const P = positions().filter((p) => p.status === "open"), m = P.length ? await M.market() : null, q = new Map(m?.rows.map((r) => [r.symbol, r])), O = P.some((p) => p.kind === "option") ? new Map((await options().catch(() => [] as Opt[])).map((o) => [o.symbol, o])) : new Map<string, Opt>(); let total = cash();
  const rows: Hold[] = P.map((p) => { const o = O.get(p.symbol), r = q.get(p.symbol), cur = p.kind === "option" ? (o ? (p.side > 0 ? o.bid : o.ask) ?? o.premium : null) : r?.last ?? null, k = p.qty * p.size, value = cur === null ? null : p.side * k * cur, pnl = cur === null ? null : p.side * k * (cur - p.price) - k * p.price * fee(p.kind, p.side); total += value ?? 0; return { ...p, name: r?.name, current: cur, value, pnl, pnl_pct: pnl === null ? null : pnl / (k * p.price), weight: null, days_left: o?.days_left, itm: o ? (o.kind === "call") === o.spot > o.strike : undefined }; });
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
