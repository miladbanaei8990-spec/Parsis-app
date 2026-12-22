// میز سهام (برگردان stock_desk.py): چهار نگاه مستقل با دلیل عددی؛ بدون امتیاز مخفی
import { Num, Series, logRet, mean, median, ok, pos, rankPct } from "./math";
import { FEES, band, realizedVols, sizeWithQueue, tomorrow } from "./rules";
import { liqOf, tape } from "./funds";
import type { Block, Row, Tape } from "./types";
export const UNIVERSE = 90, MIN_VALUE = 3e10; const STOP = 1.5, RR = 2, HOLD = 15;
const avg = (v: number[], n: number) => mean(v.slice(-n))!;

export function tech(h: Series, idx: Map<string, number>, idxDates: string[]) {
  const v = h.v, n = v.length; if (n < 160) return null;
  const r = logRet(v).filter(ok), z = r.slice(-60); if (z.filter((x) => x === 0).length / z.length > 0.3) return null;
  let j = 0, l = NaN; const i = h.d.map((d) => { while (j < idxDates.length && idxDates[j] <= d) l = idx.get(idxDates[j++])!; return l; });
  const rs = (k: number): Num => (i[n - 1 - k] > 0 ? v[n - 1] / v[n - 1 - k] / (i[n - 1] / i[n - 1 - k]) - 1 : null);
  const rv = realizedVols(r.slice(-120)), vol = Math.max(rv.daily ?? 0, rv.weekly ?? 0) || null, c = v[n - 1], ma20 = avg(v, 20), ma50 = avg(v, 50), ma150 = avg(v, 150);
  return { rs21: rs(21), rs63: rs(63), rs126: rs(126), vol, vr: rv.vr, ma20, ma50, ma150, trend: c > ma50 && ma50 > ma150, down: c < ma50 && ma50 < ma150, from_high: c / Math.max(...v.slice(-245)) - 1, stretch: vol ? (c / ma20 - 1) / (vol * Math.sqrt(20 / 245)) : null, spark: v.slice(-60) };
}
export type StockRow = { symbol: string; name: string; sector: string; last: number; close: number; prev_close: number; value: number; state: string; blocker: string | null; score: number; rs_rank: number; blocks: Block[]; band: number; queue: string | null;
  plan: { entry: number; stop: number; target: number; hold_days: number; exit: number; loss: number; qty: number; value: number }; t: NonNullable<ReturnType<typeof tech>>; tape: Tape; tomorrow: { up_room: number; down_room: number }; pe: Num; sector_pe: Num };
const sg = (x: number) => `${x > 0 ? "+" : ""}${(x * 100).toFixed(0)}%`;

export const pickUniverse = (rows: Row[]) => rows.filter((r) => r.stock && liqOf(r) >= MIN_VALUE && (r.mcap ?? 1) > 0).sort((a, b) => liqOf(b) - liqOf(a)).slice(0, UNIVERSE);
export function screen(rows: Row[], hist: Record<string, Series>, ew: Series, equity = 1e10, risk = 0.01) {
  const uni = pickUniverse(rows), idx = new Map(ew.d.map((d, i) => [d, ew.v[i]])), med: Record<string, Num> = {};
  for (const s of new Set(uni.map((r) => r.sector))) { const p = uni.filter((r) => r.sector === s && pos(r.pe) && r.pe < 200).map((r) => r.pe); med[s] = p.length >= 3 ? median(p) : null; }
  const list = uni.flatMap((r) => { const h = hist[r.symbol], t = h ? tech(h, idx, ew.d) : null; return t ? [{ r, t }] : []; });
  const rk = rankPct(list.map(({ t }) => (t.rs63 ?? 0) * 0.6 + (t.rs126 ?? 0) * 0.4));
  const out = list.map(({ r, t }, i) => judge(r, t, rk[i], med[r.sector], equity, risk)), ord: Record<string, number> = { "قابل خرید": 0, "زیر نظر": 1, "خنثی": 2, "پرهیز": 3 };
  out.sort((a, b) => ord[a.state] - ord[b.state] || b.score - a.score || b.rs_rank - a.rs_rank);
  return { rows: out, universe: uni.length, market: out.length ? { above_ma50: out.filter((x) => x.last > x.t.ma50).length / out.length, count: out.length, index_trend: ew.v.length > 50 ? ew.v[ew.v.length - 1] / avg(ew.v, 50) - 1 : null, buyable: out.filter((x) => x.state === "قابل خرید").length } : null };
}
export type Stocks = ReturnType<typeof screen>;

function judge(r: Row, t: NonNullable<ReturnType<typeof tech>>, rank: number, spe: Num, equity: number, risk: number): StockRow {
  const tp = tape(r), B: Block[] = [];
  if (t.trend && rank >= 0.6) B.push({ name: "تکنیکال", v: 1, why: `روند صعودی و قدرت نسبی بهتر از ${(rank * 100).toFixed(0)}% نمادها` });
  else if (t.down || rank <= 0.25) B.push({ name: "تکنیکال", v: -1, why: t.down ? "روند نزولی" : "از ضعیف‌ترین‌ها نسبت به شاخص هم‌وزن" });
  else B.push({ name: "تکنیکال", v: 0, why: "روند روشن نیست" });
  if (tp.power === null || tp.real_net_pct === null) B.push({ name: "تابلو", v: null, why: "حقیقی/حقوقی در دسترس نیست" });
  else B.push({ name: "تابلو", v: tp.power >= 1.2 && tp.real_net_pct > 0.03 ? 1 : tp.power <= 0.75 && tp.real_net_pct < -0.03 ? -1 : 0, why: `قدرت خریدار ${tp.power.toFixed(2)}، خالص حقیقی ${sg(tp.real_net_pct)} ارزش معاملات` });
  if (ok(r.pe) && r.pe < 0) B.push({ name: "ارزش", v: -1, why: "شرکت زیان‌ده است" });
  else if (!pos(r.pe) || !spe) B.push({ name: "ارزش", v: null, why: "P/E صنعت یا سود معتبر نداریم" });
  else { const d = r.pe / spe - 1; B.push({ name: "ارزش", v: d <= -0.15 ? 1 : d >= 0.4 ? -1 : 0, why: `P/E ${r.pe.toFixed(1)} در برابر میانه صنعت ${spe.toFixed(1)}` }); }
  const vals = B.map((b) => b.v).filter(ok), score = vals.reduce((a, b) => a + b, 0), neg = vals.filter((v) => v < 0).length, b = band("stock", r.max, r.min);
  const queue = pos(r.max) && pos(tp.bid) && tp.bid >= r.max && !tp.ask ? "صف خرید" : pos(tp.ask) && !tp.bid && pos(r.min) && tp.ask <= r.min ? "صف فروش" : null, far = (t.stretch ?? 0) > 2;
  const state = B[0].v === 1 && score >= 2 && !neg && !far && !queue ? "قابل خرید" : B[0].v === -1 || neg >= 2 ? "پرهیز" : score >= 1 ? "زیر نظر" : "خنثی";
  const entry = tp.ask ?? r.last, sh = (t.vol ?? 0.5) * Math.sqrt(HOLD / 245), stop = entry * Math.exp((-STOP * sh) / Math.SQRT2), sz = sizeWithQueue(equity, risk, entry, stop, b, 2, FEES.stock), qty = Math.min(sz.qty, Math.floor((0.05 * liqOf(r)) / entry), Math.floor((0.2 * equity) / entry));
  return { symbol: r.symbol, name: r.name, sector: r.sector, last: r.last, close: r.close, prev_close: r.prev, value: r.value, state, score, rs_rank: rank, blocks: B, band: b, queue, pe: r.pe, sector_pe: spe, t, tape: tp, tomorrow: tomorrow(r.close, r.last, b),
    blocker: queue === "صف خرید" ? "در صف خرید؛ الان خریدنی نیست" : far ? "بیش از حد از میانگین ۲۰ روزه فاصله گرفته؛ منتظر اصلاح" : null, plan: { entry, stop, target: entry + RR * (entry - stop), hold_days: HOLD, exit: sz.exit, loss: sz.loss, qty, value: qty * entry } };
}
