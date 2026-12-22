// داده زنده مستقیم از گوشی: TSETMC (بدون کلید) و در صورت قطع بودن، BrsApi با کلید خود کاربر.
// نام فیلدها با پاسخ‌های واقعی ثبت‌شده در پروژه پارسیس و کتابخانه‌های oxtapus و tsetmc تطبیق داده شده است.
import type { Series } from "../engine/math";
import { enrich } from "../engine/options";
import type { Opt, Row } from "../engine/types";
import { kvGet, kvSet, lsGet, lsSet, settings } from "./db";
const B = "https://cdn.tsetmc.com/api";
const TOTAL = "32097828799138957", EW = "67130298613737946";
type J = Record<string, any>;
export const norm = (t: unknown) => String(t ?? "").replace(/[يى]/g, "ی").replace(/ك/g, "ک").split(/\s+/).filter(Boolean).join(" ");
const n = (x: unknown): number => { const v = Number(x); return Number.isFinite(v) ? v : 0; }, nz = (x: unknown) => n(x) || null;

// ---------- زمان تهران ----------
const parts = (d = new Date()) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute }; };
export const today = () => parts().day;
export const isOpen = () => { const { day, min } = parts(), w = new Date(day + "T00:00:00Z").getUTCDay(); return w !== 4 && w !== 5 && min >= 540 && min <= 750; };
/** آخرین جلسه‌ای که قیمت پایانی‌اش قطعی است (بعد از ۱۴:۰۰)؛ تاریخچه فقط با جلسه تازه دوباره گرفته می‌شود */
const settled = () => { const { day, min } = parts(), d = new Date(day + "T00:00:00Z"); if (min < 840) d.setUTCDate(d.getUTCDate() - 1); while ([4, 5].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

// ---------- شبکه ----------
export type Status = { source: "tsetmc" | "brsapi" | null; at: number | null; done: number; total: number; label: string; error: string | null };
export const status: Status = { source: null, at: null, done: 0, total: 0, label: "", error: null };
const subs = new Set<() => void>(); export const onStatus = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const say = (s: Partial<Status>) => { Object.assign(status, s); subs.forEach((f) => f()); };
export class Offline extends Error {}
async function getJson(url: string, ms = 20000): Promise<J> {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); } finally { clearTimeout(t); }
}
const retry = async (u: string, ms?: number) => { try { return await getJson(u, ms); } catch { await new Promise((r) => setTimeout(r, 700)); return getJson(u, ms); } };
async function pool<T>(items: T[], k: number, f: (x: T) => Promise<void>) { let i = 0; await Promise.all(Array.from({ length: Math.min(k, items.length) }, async () => { while (i < items.length) await f(items[i++]); })); }

// ---------- دیده‌بان ----------
const isStock = (id: unknown) => /^IRO[13]/.test(String(id ?? ""));
export function parseWatch(mw: J[], ct: J[], sectors: Record<string, string>): Row[] {
  const C = new Map(ct.map((c) => [String(c.insCode), c])), out: Row[] = [];
  for (const r of mw) {
    const close = n(r.pcl), stock = isStock(r.insID), nav = stock ? null : nz(r.pRedTran); if (close <= 0 || (!stock && !nav)) continue;
    const vol = n(r.qtj), last = vol > 0 ? n(r.pdv) || close : close, L = ((r.blDs ?? []) as J[]).slice().sort((a, b) => n(a.n) - n(b.n)), a = L[0], c = C.get(String(r.insCode)), px = vol > 0 ? n(r.qtc) / vol : last, eps = Number(r.eps), has = L.length > 0;
    out.push({ symbol: norm(r.lva), name: norm(r.lvc), ins: String(r.insCode), sector: sectors[String(n(r.csv))] ?? "سایر", stock, last, close, prev: n(r.py) || close, volume: vol, value: n(r.qtc), mcap: n(r.ztd) * close || null, nav, max: nz(r.pMax), min: nz(r.pMin), pe: Number.isFinite(eps) && eps !== 0 && r.eps != null ? last / eps : null,
      bid: a ? nz(a.pmd) : null, ask: a ? nz(a.pmo) : null, bidVol: a ? n(a.qmd) : null, askVol: a ? n(a.qmo) : null, b5: has ? L.slice(0, 5).reduce((s, x) => s + n(x.qmd), 0) : null, a5: has ? L.slice(0, 5).reduce((s, x) => s + n(x.qmo), 0) : null,
      rb: c ? n(c.buy_I_Volume) * px : null, rs: c ? n(c.sell_I_Volume) * px : null, nb: c ? n(c.buy_CountI) : null, ns: c ? n(c.sell_CountI) : null, lb: c ? n(c.buy_N_Volume) * px : null, ls: c ? n(c.sell_N_Volume) * px : null });
  }
  const names = new Set(out.map((r) => r.symbol)); return out.filter((r) => { const m = /^(.+?)[0-9۰-۹]+$/.exec(r.symbol); return !(m && names.has(m[1])); });     // تابلوهای جانبی همان نماد
}
export function parseBrs(rows: J[], ins: Record<string, { ins: string; nav: number | null; fund: boolean; name: string }>): Row[] {
  return rows.flatMap((r) => {
    const symbol = norm(r.l18), k = ins[symbol], close = n(r.pc) || n(r.pl); if (!close || !k) return [];
    const last = n(r.pl) || close, s5 = (p: string) => [1, 2, 3, 4, 5].reduce((s, i) => s + n(r[p + i]), 0), eps = Number(r.eps);
    // NAV زنده در این منبع نیست ⇒ آخرین NAV ذخیره‌شده فقط برای شناختن صندوق؛ حباب نسبی از قیمت ساخته می‌شود
    return [{ symbol, name: k.name, ins: k.ins, sector: norm(r.cs) || "سایر", stock: !k.fund, last, close, prev: n(r.py) || close, volume: n(r.tvol), value: n(r.tval), mcap: nz(r.mv), nav: k.fund ? k.nav : null, max: nz(r.tmax), min: nz(r.tmin), pe: r.eps != null && eps ? last / eps : null, bid: nz(r.pd1), ask: nz(r.po1), bidVol: n(r.qd1), askVol: n(r.qo1), b5: s5("qd"), a5: s5("qo"),
      rb: n(r.Buy_I_Volume) * last, rs: n(r.Sell_I_Volume) * last, nb: n(r.Buy_CountI), ns: n(r.Sell_CountI), lb: n(r.Buy_N_Volume) * last, ls: n(r.Sell_N_Volume) * last }];
  });
}
async function sectors(): Promise<Record<string, string>> {
  const c = await kvGet<{ at: number; v: Record<string, string> }>("sectors"); if (c && Date.now() - c.at < 7 * 864e5) return c.v;
  try { const j = await getJson(`${B}/StaticData/GetStaticData`), v = Object.fromEntries((j.staticData as J[]).filter((x) => x.type === "IndustrialGroup").map((x) => [String(n(x.code)), norm(x.name)])); await kvSet("sectors", { at: Date.now(), v }); return v; } catch { return c?.v ?? {}; }
}
export type Market = { rows: Row[]; at: number; source: "tsetmc" | "brsapi"; traded: boolean };
let mem: Market | null = null, flight: Promise<Market> | null = null;
const FRESH = () => (isOpen() ? 45_000 : 600_000);
export function market(force = false): Promise<Market> {
  if (!force && mem && Date.now() - mem.at < FRESH()) return Promise.resolve(mem);
  return (flight ??= load().finally(() => { flight = null; }));
}
async function load(): Promise<Market> {
  say({ label: "دریافت تابلوی بازار", error: null }); let why = "";
  try {
    const [mw, ct, sec] = await Promise.all([retry(`${B}/ClosingPrice/GetMarketWatch?market=0&industrialGroup=&paperTypes%5B0%5D=1&showTraded=false&withBestLimits=true`, 40000), retry(`${B}/ClientType/GetClientTypeAll`, 30000).catch(() => ({ clientTypeAllDto: [] })), sectors()]);
    const rows = parseWatch(mw.marketwatch ?? [], ct.clientTypeAllDto ?? [], sec); if (rows.length < 100) throw new Error("دیده‌بان خالی برگشت");
    await kvSet("ins", Object.fromEntries(rows.map((r) => [r.symbol, { ins: r.ins, nav: r.nav, fund: !r.stock, name: r.name }])));
    return done({ rows, at: Date.now(), source: "tsetmc", traded: rows.some((r) => r.value > 0) });
  } catch (e) { why = (e as Error).message; }
  const key = settings().brsKey, ins = await kvGet<Record<string, any>>("ins");
  if (key && ins) try { const j = await brs("Tsetmc/AllSymbols.php", key), rows = parseBrs((Array.isArray(j) ? j : j.data ?? []) as J[], ins); if (rows.length > 100) return done({ rows, at: Date.now(), source: "brsapi", traded: rows.some((r) => r.value > 0) }); why = "پاسخ BrsApi خالی بود"; } catch (e) { why = (e as Error).message; }
  const msg = navigator.onLine === false ? "اینترنت گوشی وصل نیست." : `به سایت بورس (TSETMC) وصل نشدم. اگر فیلترشکن روشن است خاموشش کن؛ این سایت فقط از اینترنت ایران باز می‌شود.${why ? ` (${why})` : ""}`;
  say({ error: msg, label: "" }); throw new Offline(msg);
}
const done = (m: Market) => { mem = m; say({ source: m.source, at: m.at, label: "", error: null }); return m; };
/** سقف محلی ۵۰۰ درخواست در روز؛ کلید فقط به خود BrsApi فرستاده می‌شود */
async function brs(path: string, key: string): Promise<J> {
  const d = today(), b = lsGet<{ d: string; n: number }>("brsBudget", { d, n: 0 }), used = b.d === d ? b.n : 0; if (used >= 500) throw new Error("سقف روزانه BrsApi در این گوشی پر شد"); lsSet("brsBudget", { d, n: used + 1 });
  return getJson(`https://Api.BrsApi.ir/${path}?key=${encodeURIComponent(key)}`, 30000);
}

// ---------- تاریخچه (تعدیل با قیمت پایه، مثل tsetmc.daily_history) ----------
export function adjust(rows: J[]): Series {
  const R = rows.filter((r) => n(r.pClosing) > 0).sort((a, b) => n(a.dEven) - n(b.dEven)), v = R.map((r) => n(r.pClosing)); let f = 1;
  for (let i = R.length - 1; i > 0; i--) { const base = n(R[i].priceYesterday), k = base > 0 ? base / n(R[i - 1].pClosing) : 1; if (k < 0.995 || k > 1.5) f *= k; v[i - 1] *= f; }
  return { d: R.map((r) => { const s = String(r.dEven); return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; }), v };
}
type Cached = { s: string; len: number; at: number; h: Series }; const H = new Map<string, Cached>();
export async function histories(list: { symbol: string; ins: string }[], len: number, label: string): Promise<Record<string, Series>> {
  const out: Record<string, Series> = {}, S = settled(), miss: typeof list = [], old: Record<string, Series> = {};
  await Promise.all(list.map(async (x) => { const c = H.get(x.ins) ?? (await kvGet<Cached>("h:" + x.ins)); if (c) H.set(x.ins, c); if (c && c.len >= len && c.s >= S) out[x.symbol] = c.h; else { miss.push(x); if (c) old[x.symbol] = c.h; } }));
  if (!miss.length) return out;
  let i = 0, bad = 0; say({ label, done: 0, total: miss.length });
  await pool(miss, 6, async (x) => {
    if (bad < 8) try { const j = await retry(`${B}/ClosingPrice/GetClosingPriceDailyList/${x.ins}/${len}`, 25000), h = adjust((j.closingPriceDaily ?? []) as J[]), c = { s: S, len, at: Date.now(), h }; H.set(x.ins, c); out[x.symbol] = h; void kvSet("h:" + x.ins, c); bad = 0; } catch { bad++; }
    if (!out[x.symbol] && old[x.symbol]) out[x.symbol] = old[x.symbol];
    say({ done: ++i });
  });
  say({ label: "", done: 0, total: 0 }); return out;
}
export async function index(which: "total" | "ew"): Promise<Series> {
  const k = "ix:" + which, S = settled(), c = await kvGet<{ s: string; h: Series }>(k); if (c && c.s >= S) return c.h;
  try { const j = await retry(`${B}/Index/GetIndexB2History/${which === "ew" ? EW : TOTAL}`, 40000), R = (j.indexB2 as J[]).slice().sort((a, b) => n(a.dEven) - n(b.dEven)).slice(-900), h = { d: R.map((r) => { const s = String(r.dEven); return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; }), v: R.map((r) => n(r.xNivInuClMresIbs)) }; await kvSet(k, { s: S, h }); return h; } catch (e) { if (c) return c.h; throw e; }
}

// ---------- آپشن ----------
export function parseOptions(rows: J[], mk: Map<string, Row>, rf: number): Opt[] {
  return rows.flatMap((r) => {
    const strike = n(r.strikePrice), e = String(r.endDate ?? ""), ua = norm(r.lVal18AFC_UA ?? r.lval30_UA ?? r.lVal30_UA), spot = n(r.pDrCotVal_UA) || n(r.pClosing_UA); if (!strike || e.length < 8 || !ua || !spot) return [];
    const m = mk.get(ua), blocked = !!(m && m.max && m.bid && m.bid >= m.max && !m.ask), expiry = `${e.slice(0, 4)}-${e.slice(4, 6)}-${e.slice(6, 8)}`;
    return (["call", "put"] as const).flatMap((kind) => { const x = kind === "call" ? "_C" : "_P", symbol = norm(r["lVal18AFC" + x]); if (!symbol) return []; const vol = n(r["qTotTran5J" + x]), close = n(r["pClosing" + x]);
      return [enrich({ symbol, underlying: ua, kind, strike, expiry, days_left: n(r.remainedDay), size: n(r.contractSize) || 1000, bid: nz(r["pMeDem" + x]), ask: nz(r["pMeOf" + x]), bidVol: r["qTitMeDem" + x] ?? null, askVol: r["qTitMeOf" + x] ?? null, value: n(r["qTotCap" + x]), oi: n(r["oP" + x]), last: vol > 0 ? n(r["pDrCotVal" + x]) || close : close, spot, uaAsk: m?.ask ?? null, uaBlocked: blocked, etf: !!m?.nav }, rf)]; });
  });
}
let om: { at: number; v: J[] } | null = null;
export async function optionRows(): Promise<J[]> {
  if (om && Date.now() - om.at < FRESH()) return om.v; say({ label: "دریافت زنجیره آپشن" });
  const r = await Promise.allSettled([1, 2].map((i) => retry(`${B}/Instrument/GetInstrumentOptionMarketWatch/${i}`, 30000))); say({ label: "" });
  const v = r.flatMap((x) => (x.status === "fulfilled" ? (x.value.instrumentOptMarketWatch as J[]) ?? [] : [])); if (!v.length) throw new Offline("زنجیره آپشن از TSETMC نرسید؛ چند لحظه دیگر دوباره امتحان کن."); om = { at: Date.now(), v }; return v;
}
/** حقیقی/حقوقی ۶۰ روز گذشته (برای روز اول که هنوز چیزی در گوشی ذخیره نشده) */
export async function clientHistory(ins: string): Promise<{ day: string; power: number | null; value: number; real_net: number }[]> {
  const j = await retry(`${B}/ClientType/GetClientTypeHistory/${ins}`, 25000);
  return ((j.clientType ?? []) as J[]).map((r) => { const s = String(r.recDate), b = n(r.buy_I_Value), x = n(r.sell_I_Value), nb = n(r.buy_I_Count), ns = n(r.sell_I_Count); return { day: `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`, power: nb && ns && x ? b / nb / (x / ns) : null, value: b + n(r.buy_N_Value), real_net: b - x }; }).sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-70);
}
