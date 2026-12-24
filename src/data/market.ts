// داده زنده مستقیم از گوشی: TSETMC (بدون کلید) و در صورت قطع بودن، BrsApi با کلید خود کاربر.
// نام فیلدها با پاسخ‌های واقعی ثبت‌شده در پروژه پارسیس و کتابخانه‌های oxtapus و tsetmc تطبیق داده شده است.
import { Bars, candles, join } from "../engine/zones";
import type { Series } from "../engine/math";
import { enrich } from "../engine/options";
import { classify } from "../engine/funds";
import type { Opt, Row } from "../engine/types"; import type { Day, Tape } from "../engine/tape";
import { kvDel, kvKeys, kvGet, kvSet, lsGet, lsSet, settings } from "./db"; import * as Cal from "../engine/calendar";
const B = "https://cdn.tsetmc.com/api";
const TOTAL = "32097828799138957", EW = "67130298613737946";
type J = Record<string, any>;
export const norm = (t: unknown) => String(t ?? "").replace(/[يى]/g, "ی").replace(/ك/g, "ک").split(/\s+/).filter(Boolean).join(" ");
const n = (x: unknown): number => { const v = Number(x); return Number.isFinite(v) ? v : 0; }, nz = (x: unknown) => n(x) || null;

// ---------- زمان تهران ----------
const parts = (d = new Date()) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute }; };
export const today = () => parts().day;
export const isOpen = () => { const { day, min } = parts(); return !Cal.isOff(day) && min >= 540 && min <= 750; };
/** آخرین جلسه‌ای که قیمت پایانی‌اش قطعی است (بعد از ۱۴:۰۰)؛ تاریخچه فقط با جلسه تازه دوباره گرفته می‌شود */
const settled = () => { const { day, min } = parts(); return Cal.isOff(day) || min < 840 ? Cal.prevWork(day) : day; };

// ---------- تعطیلی‌های خارج از تقویم ----------
export const marks = () => lsGet<Cal.Mark[]>("marks", []); Cal.setMarks(marks());
const putMarks = (L: Cal.Mark[]) => { const old = Cal.addDays(today(), -400), v = L.filter((m) => m.day >= old); lsSet("marks", v); Cal.setMarks(v); };
/** null یعنی برگشت به حالت خودکار */
export const markDay = (day: string, off: boolean | null) => { const L = marks().filter((m) => !(m.day === day && m.src === "manual")); putMarks(off === null ? L : [...L, { day, off, src: "manual", text: off ? "تعطیلی که خودت ثبت کردی" : "خودت باز ثبت کردی" }]); };
export const notice = { at: 0, error: "", n: 0 };
/** اطلاعیه‌های خود بورس (پیام ناظر)؛ هر ساعت یک بار. true یعنی تقویم عوض شد */
export async function readNotices(force = false): Promise<boolean> {
  if (!force && Date.now() - notice.at < 3600_000) return false; notice.at = Date.now(); const before = JSON.stringify(marks()); try { const R = (await Promise.all([0, 1].map((f) => getJson(`${B}/Msg/GetMsgByFlow/${f}/100`, 20000).then((j) => (j.msg ?? []) as J[], (e) => { if (!f) throw e; return [] as J[]; })))).flat(); notice.n = R.length; notice.error = R.length ? "" : "فهرست اطلاعیه خالی بود"; const from = Cal.addDays(today(), -20), add: Cal.Mark[] = []; for (const r of R) { const d = iso(r.dEven); if (d < from) continue; for (const day of Cal.readNotice(String(r.tseTitle ?? ""), String(r.tseDesc ?? ""), d)) if (!add.some((x) => x.day === day)) add.push({ day, off: true, src: "tsetmc", text: "تعطیلی اعلام‌شده بورس", v: 2 }); } putMarks([...marks().filter((m) => !(m.src === "tsetmc" && (m.v !== 2 || add.some((a) => a.day === m.day)))), ...add]); } catch (e) { notice.error = (e as Error).message; } return JSON.stringify(marks()) !== before;
}
/** تابلو حرف آخر را می‌زند: بیست دقیقه بعد از شروع هیچ معامله‌ای نیست ⇒ تعطیل؛ معامله هست ⇒ باز، حتی اگر تقویم چیز دیگری بگوید */
function boardSays(traded: boolean, n: number): void { const { day, min } = parts(), L = marks(), had = L.find((m) => m.day === day && m.src === "board"); if (n < 300 || min < 560 || min > 750) return; const planned = Cal.offInfo(day), rest = L.filter((m) => m !== had); if (traded) { if (had?.off || (planned && !had)) { if (Cal.getMark(day)?.src !== "manual") { Cal.setMarks(rest); putMarks(Cal.offInfo(day) ? [...rest, { day, off: false, src: "board", text: "بازار باز است" }] : rest); } } } else if (!planned) putMarks([...rest, { day, off: true, src: "board", text: "امروز معامله‌ای انجام نشده" }]); }
/** روزهای هفته که در شاخص معامله ندارند و در تقویم رسمی هم نیستند: تعطیلی‌های ناگهانی گذشته */
export async function pastSudden(): Promise<string[]> { const d = (await index("ew").catch(() => ({ d: [] as string[], v: [] }))).d; if (d.length < 50) return []; const S = new Set(d), out: string[] = [], a = Cal.fromJ(Cal.OFFICIAL_FROM, 1, 5); for (let x = d[d.length - 1]; x >= a; x = Cal.addDays(x, -1)) { const w = Cal.dow(x); if (w !== 4 && w !== 5 && !S.has(x) && !Cal.yearOff(Cal.toJ(x)[0]).has(x)) out.push(x); } return out; }

// ---------- شبکه ----------
export type Status = { source: "tsetmc" | "brsapi" | null; at: number | null; done: number; total: number; label: string; error: string | null; session: string | null };
export const status: Status = { source: null, at: null, done: 0, total: 0, label: "", error: null, session: null };
const subs = new Set<() => void>(); export const onStatus = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const say = (s: Partial<Status>) => { Object.assign(status, s); subs.forEach((f) => f()); };
export class Offline extends Error {}
async function getJson(url: string, ms = 20000): Promise<J> {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); } finally { clearTimeout(t); }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const diag = { ok: 0, fail: 0, error: "" };
const retry = async (u: string, ms?: number) => { try { return await getJson(u, ms); } catch { await new Promise((r) => setTimeout(r, 700)); return getJson(u, ms); } };
async function pool<T>(items: T[], k: number, f: (x: T) => Promise<void>) { let i = 0; await Promise.all(Array.from({ length: Math.min(k, items.length) }, async () => { while (i < items.length) await f(items[i++]); })); }

// ---------- دیده‌بان ----------
const isStock = (id: unknown) => /^IRO[13]/.test(String(id ?? ""));
export function parseWatch(mw: J[], ct: J[], sectors: Record<string, string>): Row[] {
  const C = new Map(ct.map((c) => [String(c.insCode), c])), out: Row[] = [];
  for (const r of mw) {
    const close = n(r.pcl), stock = isStock(r.insID), nav = stock ? null : nz(r.pRedTran); if (close <= 0 || (!stock && !nav)) continue;
    const vol = n(r.qtj), last = vol > 0 ? n(r.pdv) || close : close, L = ((r.blDs ?? []) as J[]).slice().sort((a, b) => n(a.n) - n(b.n)), a = L[0], c0 = C.get(String(r.insCode)), c = c0 && n(c0.buy_CountI) + n(c0.buy_CountN) > 0 ? c0 : null, px = vol > 0 ? n(r.qtc) / vol : last, eps = Number(r.eps), has = L.length > 0;
    out.push({ symbol: norm(r.lva), name: norm(r.lvc), ins: String(r.insCode), sector: sectors[String(n(r.csv))] ?? "سایر", stock, last, close, prev: n(r.py) || close, volume: vol, value: n(r.qtc), mcap: n(r.ztd) * close || null, nav, max: nz(r.pMax), min: nz(r.pMin), pe: Number.isFinite(eps) && eps !== 0 && r.eps != null ? last / eps : null,
      bid: a ? nz(a.pmd) : null, ask: a ? nz(a.pmo) : null, bidVol: a ? n(a.qmd) : null, askVol: a ? n(a.qmo) : null, b5: has && a && (n(a.pmd) || n(a.pmo)) ? L.slice(0, 5).reduce((s, x) => s + n(x.qmd), 0) : null, a5: has && a && (n(a.pmd) || n(a.pmo)) ? L.slice(0, 5).reduce((s, x) => s + n(x.qmo), 0) : null,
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
export type Market = { rows: Row[]; at: number; source: "tsetmc" | "brsapi"; traded: boolean;
  /** اگر امروز هنوز معامله‌ای نشده: روز آخرین جلسه که داده‌ها از آن است */ session: string | null };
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
    return done(await complete(rows));
  } catch (e) { why = (e as Error).message; }
  const key = settings().brsKey, ins = await kvGet<Record<string, any>>("ins");
  if (key && ins) try { const j = await brs("Tsetmc/AllSymbols.php", key), rows = parseBrs((Array.isArray(j) ? j : j.data ?? []) as J[], ins); if (rows.length > 100) return done({ rows, at: Date.now(), source: "brsapi", traded: rows.some((r) => r.value > 0), session: null }); why = "پاسخ BrsApi خالی بود"; } catch (e) { why = (e as Error).message; }
  const msg = navigator.onLine === false ? "اینترنت گوشی وصل نیست." : `به سایت بورس (TSETMC) وصل نشدم. اگر فیلترشکن روشن است خاموشش کن؛ این سایت فقط از اینترنت ایران باز می‌شود.${why ? ` (${why})` : ""}`;
  say({ error: msg, label: "" }); throw new Offline(msg);
}
/** بعد از نیمه‌شب تا اولین معامله، تابلو ارزش و سفارش و حقیقی/حقوقی را صفر می‌دهد ⇒ آخرین جلسه مبنا می‌شود */
async function complete(rows: Row[]): Promise<Market> {
  const traded = rows.some((r) => r.value > 0); boardSays(traded, rows.length); const lv = (await kvGet<Record<string, number>>("lv")) ?? {}, base = { at: Date.now(), source: "tsetmc" as const };
  if (traded) {
    if (parts().min >= 755) { await kvSet("snap", { day: today(), rows }); await kvSet("lv", { ...lv, ...Object.fromEntries(rows.filter((r) => r.value > 0).map((r) => [r.ins, r.value])) }); }
    else for (const r of rows) r.liq = lv[r.ins];
    return { ...base, rows, traded, session: null };
  }
  const probe = rows.filter((r) => r.nav && classify(r.symbol, r.name) === "gold").slice(0, 4), days = await Promise.all(probe.map((r) => retry(`${B}/ClosingPrice/GetClosingPriceDailyList/${r.ins}/8`).then((j) => lastOf((j.closingPriceDaily ?? []) as J[])?.day ?? "", () => "")));
  const session = days.sort().pop() || null, snap = await kvGet<{ day: string; rows: Row[] }>("snap");
  if (session && snap?.day === session) { const now = new Map(rows.map((r) => [r.ins, r])); return { ...base, traded, session, rows: snap.rows.map((r) => ({ ...r, nav: now.get(r.ins)?.nav ?? r.nav })) }; }
  for (const r of rows) r.liq = lv[r.ins];
  return { ...base, rows, traded, session };
}
/** جای خالی ارزش معاملات و تغییر قیمت از ردیف آخر تاریخچه؛ نمادی که در آن جلسه معامله نشده (متوقف) خالی می‌ماند */
export async function fillSession(m: Market, rows: Row[]): Promise<void> {
  if (m.traded) return; const add: Record<string, number> = {}, L = rows.flatMap((r) => { const l = H.get(r.ins)?.last; return l && l.value > 0 ? [{ r, l }] : []; }), c = new Map<string, number>(); if (!L.length) return;
  // روز جلسه = روزی که بیشتر نمادها در آن معامله شده‌اند، نه پاسخ یک درخواست جدا که ممکن است جلوتر یا عقب‌تر باشد
  for (const { l } of L) c.set(l.day, (c.get(l.day) ?? 0) + 1); const day = [...c].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0][0];
  if (L.length >= 5 && m.session !== day) { m.session = day; say({ session: day }); }
  for (const { r, l } of L) if (!(r.value > 0) && l.day >= (L.length >= 5 ? day : m.session ?? day)) { r.value = r.liq = l.value; r.volume = l.volume; add[r.ins] = l.value; if (Math.abs(l.close / r.close - 1) < 1e-6) { r.last = l.last || r.last; r.prev = l.prev || r.prev; } }
  if (Object.keys(add).length) await kvSet("lv", { ...(await kvGet<Record<string, number>>("lv")), ...add });
}
export async function fillFlow(m: Market, rows: Row[], label: string): Promise<void> {
  if (m.traded || !m.session) return; const list = rows.filter((r) => r.nb === null && r.value > 0), day = m.session.replace(/-/g, ""); if (!list.length) return;
  // نشانی تک‌روز روی بعضی شبکه‌ها باز نمی‌شود ⇒ اگر نمونه اول نیامد، تاریخچه کامل (سنگین‌تر، پس فقط ۶۰ نماد پرمعامله)
  const url = `${B}/ClientType/GetClientTypeHistory/`, cached = new Map<string, J>(); await Promise.all(list.map(async (r) => { const c = await kvGet<{ day: string; v: J }>("f:" + r.ins); if (c?.day === day) cached.set(r.ins, c.v); }));
  const need = list.filter((r) => !cached.has(r.ins)).sort((a, b) => b.value - a.value), pickDay = (j: J) => { const a = Array.isArray(j.clientType) ? (j.clientType as J[]) : j.clientType ? [j.clientType as J] : []; return a.find((x) => String(x.recDate) === day) ?? null; };
  const single = need.length > 0 && !!(await getJson(url + `${need[0].ins}/${day}`, 10000).then(pickDay, () => null)), go = single ? need : need.slice(0, 60); let i = 0, bad = 0; if (go.length) say({ label, done: 0, total: go.length });
  await pool(go, 4, async (r) => { if (bad < 10) try { const v = pickDay(await getJson(url + r.ins + (single ? `/${day}` : ""), 25000)); if (v) { cached.set(r.ins, v); void kvSet("f:" + r.ins, { day, v }); } bad = 0; } catch { bad++; } say({ done: ++i }); });
  for (const r of list) { const v = cached.get(r.ins); if (v && n(v.buy_I_Count) + n(v.buy_N_Count) > 0) { r.rb = n(v.buy_I_Value); r.rs = n(v.sell_I_Value); r.nb = n(v.buy_I_Count); r.ns = n(v.sell_I_Count); r.lb = n(v.buy_N_Value); r.ls = n(v.sell_N_Value); } }
  say({ label: "", done: 0, total: 0 });
}
const iso = (d: unknown) => { const s = String(d); return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; };
const done = (m: Market) => { mem = m; say({ session: m.session, source: m.source, at: m.at, label: "", error: null }); return m; };
/** قیمت لحظه‌ای چند نماد با درخواست سبک؛ اگر این نشانی جواب نداد، از تابلوی کامل (هر ۴۵ ثانیه) */
let light = true;
export async function quotes(L: { s: string; ins?: string }[]): Promise<Map<string, number>> {
  const o = new Map<string, number>(), U = [...new Map(L.map((x) => [x.s, x])).values()].slice(0, 40); let bad = 0;
  if (light) await pool(U.filter((x) => x.ins), 5, async (x) => { if (bad < 3) try { const p = n((await getJson(`${B}/ClosingPrice/GetClosingPriceInfo/${x.ins}`, 8000)).closingPriceInfo?.pDrCotVal); if (p > 0) o.set(x.s, p); else bad++; } catch { bad++; } });
  if (!o.size) { light = false; const m = await market(), q = new Map(m.rows.map((r) => [r.symbol, r.last])); for (const x of U) if (q.get(x.s)) o.set(x.s, q.get(x.s)!); } return o;
}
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
type Last = { day: string; value: number; volume: number; last: number; close: number; prev: number };
type Cached = { s: string; len: number; at: number; h: Series; val: number[]; last: Last | null; b?: Bars };
/** کندل روزانه تعدیل‌شده، هم‌ردیف با h */
export function barsOf(R0: J[], h: Series): Bars { const R = R0.filter((r) => n(r.pClosing) > 0).sort((a, b) => n(a.dEven) - n(b.dEven)).slice(0, h.d.length), b: Bars = { d: h.d, o: [], h: [], l: [], c: [] }; R.forEach((r, i) => { const k = h.v[i] / n(r.pClosing), c = n(r.pDrCotVal) || n(r.pClosing), o = n(r.priceFirst) || c, hi = Math.max(n(r.priceMax), o, c), lo = Math.min(n(r.priceMin) || c, o, c); b.o.push(o * k); b.h.push(hi * k); b.l.push(lo * k); b.c.push(c * k); }); return b; }
const joinBars = (a: Bars, b: Bars, d: string[]): Bars | undefined => { const i = b.d.indexOf(a.d[a.d.length - 1]); if (i < 0) return undefined; const f = b.c[i] / a.c[a.c.length - 1], k = Math.abs(f - 1) < 1e-4 ? 1 : f, m = (x: "o" | "h" | "l" | "c") => [...a[x].map((y) => y * k), ...b[x].slice(i + 1)]; return { d, o: m("o"), h: m("h"), l: m("l"), c: m("c") }; };
/** روزی که نماد هیچ معامله‌ای نداشته (تعطیلی ناگهانی، توقف) در پاسخ بورس با حجم صفر و قیمت تکراری می‌آید؛ جلسه معاملاتی نیست و نباید در نوسان، محدوده و شمارش روزها حساب شود */
export const traded = (b: Bars, val: number[]): Bars => { if (val.length !== b.d.length || val.every((x) => x > 0)) return b; const k = <T,>(a: T[]) => a.filter((_, i) => val[i] > 0); return { d: k(b.d), o: k(b.o), h: k(b.h), l: k(b.l), c: k(b.c) }; };
const clean = new WeakMap<Bars, Bars>();
export const bars = (ins: string): Bars | undefined => { const x = H.get(ins); if (!x?.b) return undefined; let c = clean.get(x.b); if (!c) clean.set(x.b, (c = traded(x.b, x.val))); return c; };
const valOf = (R: J[]) => R.filter((r) => n(r.pClosing) > 0).sort((a, b) => n(a.dEven) - n(b.dEven)).map((r) => n(r.qTotCap) || n(r.qTotTran5J) * n(r.pClosing));
/** چند روز تازه به تاریخچه ذخیره‌شده وصل می‌شود؛ رویداد شرکتی تازه، گذشته را هم تعدیل می‌کند. اگر روز مشترکی نبود، null */
export function stitch(o: { h: Series; val: number[] }, h: Series, val: number[]): { h: Series; val: number[] } | null {
  const d = o.h.d[o.h.d.length - 1], i = h.d.indexOf(d); if (i < 0 || !o.val || o.val.length !== o.h.d.length) return null; const k = h.v[i] / o.h.v[o.h.v.length - 1]; if (!(k > 0) || k > 1.02) return null; const f = Math.abs(k - 1) < 1e-4 ? 1 : k; return { h: { d: [...o.h.d, ...h.d.slice(i + 1)], v: [...o.h.v.map((x) => x * f), ...h.v.slice(i + 1)] }, val: [...o.val, ...val.slice(i + 1)] };
}
export const values = (ins: string) => H.get(ins)?.val ?? [];
const upTo = (h: Series, day?: string): Series => { let k = h.d.length; if (day) while (k && h.d[k - 1] > day) k--; return k === h.d.length ? h : { d: h.d.slice(0, k), v: h.v.slice(0, k) }; };
/** آخرین روزی که واقعاً معامله شده؛ ردیف‌های خالی انتهای فهرست (روز تازه یا تعطیل) رد می‌شوند */
export const lastOf = (R: J[]): Last | null => {
  const s = R.filter((r) => n(r.pClosing) > 0).sort((a, b) => n(b.dEven) - n(a.dEven)), val = (r: J) => n(r.qTotCap) || n(r.qTotTran5J) * n(r.pClosing), x = s.slice(0, 6).find((r) => val(r) > 0);
  return x ? { day: iso(x.dEven), value: val(x), volume: n(x.qTotTran5J), last: n(x.pDrCotVal), close: n(x.pClosing), prev: n(x.priceYesterday) } : null;
}; const H = new Map<string, Cached>();
export async function histories(list: { symbol: string; ins: string }[], len: number, label: string): Promise<Record<string, Series>> {
  const out: Record<string, Series> = {}, S = settled(), miss: typeof list = [], old: Record<string, Series> = {};
  await Promise.all(list.map(async (x) => { const c = H.get(x.ins) ?? (await kvGet<Cached>("h5:" + x.ins)); if (c) H.set(x.ins, c); if (c?.b && c.len >= len && c.s >= S) out[x.symbol] = c.h; else { miss.push(x); if (c) old[x.symbol] = c.h; } }));
  if (!miss.length) return out;
  let i = 0, bad = 0; const one = async (x: (typeof list)[0]) => {
    if (bad >= 25) return; if (bad >= 6) await wait(1500);
    try {
      const p = H.get(x.ins), get = async (k: number) => { const R = ((await getJson(`${B}/ClosingPrice/GetClosingPriceDailyList/${x.ins}/${k}`, 25000)).closingPriceDaily ?? []) as J[], last = lastOf(R), h = upTo(adjust(R), last?.day); return { last, h, val: valOf(R).slice(0, h.d.length), b: barsOf(R, h) as Bars | undefined }; };
      let g: Awaited<ReturnType<typeof get>> | null = null, got = len; if (p?.b && p.len >= len && p.h.d.length > 20 && Date.parse(S) - Date.parse(p.h.d[p.h.d.length - 1]) < 12 * 864e5) { const q = await get(15), m = q.last && stitch(p, q.h, q.val); if (m) { const b = joinBars(p.b, q.b!, m.h.d); if (b) { g = { ...m, last: q.last, b }; got = p.len; } } } g ??= await get(len);
      const was = p?.h.d ?? []; if (was.length && (g.h.d.at(-1) ?? "") < was[was.length - 1]) throw new Error("پاسخ ناقص از بورس"); // تاریخچه ناقص جای کامل را نمی‌گیرد
      const h = g.h, c: Cached = { s: S, len: got, at: Date.now(), h, val: g.val, last: g.last, b: g.b }; const z = H.get(x.ins); out[x.symbol] = h; if (!z || z.s < S || z.len <= c.len) H.set(x.ins, c); if (H.get(x.ins) === c && h.v.length) void kvSet("h5:" + x.ins, c); bad = 0; diag.ok++;
    } catch (e) { bad++; diag.fail++; diag.error = (e as Error).message; }
  };
  say({ label, done: 0, total: miss.length }); await pool(miss, 4, async (x) => { await one(x); say({ done: ++i }); });
  // دور دوم آرام‌تر برای آن‌هایی که بورس رد کرده
  const again = miss.filter((x) => !out[x.symbol]); if (again.length) { await wait(2000); bad = 0; i = 0; say({ label: label + " (تلاش دوم)", done: 0, total: again.length }); await pool(again, 2, async (x) => { await one(x); say({ done: ++i }); }); }
  for (const x of miss) if (!out[x.symbol] && old[x.symbol]) out[x.symbol] = old[x.symbol];
  say({ label: "", done: 0, total: 0 }); return out;
}
export async function index(which: "total" | "ew"): Promise<Series> {
  const k = "ix2:" + which, S = settled(), c = await kvGet<{ s: string; h: Series }>(k); if (c && c.s >= S) return c.h;
  try { const j = await retry(`${B}/Index/GetIndexB2History/${which === "ew" ? EW : TOTAL}`, 40000), R = (j.indexB2 as J[]).slice().sort((a, b) => n(a.dEven) - n(b.dEven)).slice(-2600), h = { d: R.map((r) => { const s = String(r.dEven); return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; }), v: R.map((r) => n(r.xNivInuClMresIbs)) }; await kvSet(k, { s: S, h }); return h; } catch (e) { if (c) return c.h; throw e; }
}

// ---------- آپشن ----------
export function parseOptions(rows: J[], mk: Map<string, Row>, rf: number): Opt[] {
  return rows.flatMap((r) => {
    const strike = n(r.strikePrice), e = String(r.endDate ?? ""), ua = norm(r.lVal18AFC_UA ?? r.lval30_UA ?? r.lVal30_UA), spot = n(r.pDrCotVal_UA) || n(r.pClosing_UA); if (!strike || e.length < 8 || !ua || !spot) return [];
    const m = mk.get(ua), blocked = !!(m && m.max && m.bid && m.bid >= m.max && !m.ask), expiry = `${e.slice(0, 4)}-${e.slice(4, 6)}-${e.slice(6, 8)}`;
    return (["call", "put"] as const).flatMap((kind) => { const x = kind === "call" ? "_C" : "_P", symbol = norm(r["lVal18AFC" + x]); if (!symbol) return []; const vol = n(r["qTotTran5J" + x]), close = n(r["pClosing" + x]);
      return [enrich({ symbol, underlying: ua, kind, strike, expiry, days_left: n(r.remainedDay), size: n(r.contractSize) || 1000, bid: nz(r["pMeDem" + x]), ask: nz(r["pMeOf" + x]), bidVol: r["qTitMeDem" + x] ?? null, askVol: r["qTitMeOf" + x] ?? null, value: n(r["qTotCap" + x]), oi: n(r["oP" + x]), last: vol > 0 ? n(r["pDrCotVal" + x]) || close : close, spot, uaAsk: m?.ask ?? null, uaBlocked: blocked, etf: !!m?.nav, ins: String(r["insCode" + x] ?? "") }, rf)]; });
  });
}
let om: { at: number; v: J[] } | null = null;
export async function optionRows(): Promise<J[]> {
  if (om && Date.now() - om.at < FRESH()) return om.v; say({ label: "دریافت زنجیره آپشن" });
  const r = await Promise.allSettled([1, 2].map((i) => retry(`${B}/Instrument/GetInstrumentOptionMarketWatch/${i}`, 30000))); say({ label: "" });
  const v = r.flatMap((x) => (x.status === "fulfilled" ? (x.value.instrumentOptMarketWatch as J[]) ?? [] : [])); if (!v.length) throw new Offline("زنجیره آپشن از TSETMC نرسید؛ چند لحظه دیگر دوباره امتحان کن."); om = { at: Date.now(), v }; return v;
}
/** زنجیره کامل: در جلسه، سفارش‌های زنده؛ بیرون از جلسه، عکس پایان جلسه یا آخرین معامله قراردادهای فعال (غیرقابل اجرا) */
export async function chain(m: Market, rf: number): Promise<Opt[]> {
  const raw = await optionRows(), mk = new Map(m.rows.map((r) => [r.symbol, r])), all = parseOptions(raw, mk, rf);
  if (m.traded) { if (parts().min >= 755) void kvSet("osnap", { day: today(), v: raw }); return all; }
  const shut = (o: Opt[]) => o.map((x) => ({ ...x, uaBlocked: true })), s = await kvGet<{ day: string; v: J[] }>("osnap"); if (m.session && s?.day === m.session) return shut(parseOptions(s.v, mk, rf));
  if (all.some((o) => o.value > 0 && o.ask)) return shut(all);
  const pick = all.filter((o) => o.ins && o.oi > 0 && o.days_left > 0 && Math.abs(Math.log(o.strike / o.spot)) < 0.45).sort((a, b) => b.oi - a.oi).slice(0, 220), out: Opt[] = []; let i = 0, bad = 0; say({ label: "آخرین معامله آپشن‌ها", done: 0, total: pick.length });
  await pool(pick, 6, async (o) => {
    const k = "o:" + o.ins; let l = await kvGet<Last>(k);
    if (l?.day !== m.session) { l = null; if (bad < 8) try { l = lastOf(((await retry(`${B}/ClosingPrice/GetClosingPriceDailyList/${o.ins}/8`, 15000)).closingPriceDaily ?? []) as J[]); if (l) void kvSet(k, l); bad = 0; } catch { bad++; } }
    if (l && l.day === m.session && l.value > 0 && l.last > 0) out.push(enrich({ ...o, spot: mk.get(o.underlying)?.last ?? o.spot, ...(o.bid && o.ask && o.ask >= o.bid ? {} : { bid: l.last, ask: l.last, bidVol: null, askVol: null }), last: l.last, value: l.value, uaBlocked: true }, rf));
    say({ done: ++i });
  });
  say({ label: "", done: 0, total: 0 }); return out;
}
/** قیمت خام روزانه قراردادها برای آزمون استراتژی با قیمت واقعی */
export async function contracts(list: Opt[], day: string): Promise<{ symbol: string; underlying: string; kind: "call" | "put"; strike: number; expiry: string; etf: boolean; d: string[]; v: number[]; val: number[] }[]> {
  const out: Awaited<ReturnType<typeof contracts>> = []; let i = 0, bad = 0; say({ label: "تاریخچه قراردادهای آپشن", done: 0, total: list.length });
  await pool(list, 4, async (o) => { const k = "oh:" + o.ins; let c = await kvGet<{ day: string; d: string[]; v: number[]; val: number[] }>(k); if (c?.day !== day && bad < 12) try { const R = (((await retry(`${B}/ClosingPrice/GetClosingPriceDailyList/${o.ins}/120`, 20000)).closingPriceDaily ?? []) as J[]).filter((r) => n(r.pClosing) > 0).sort((a, b) => n(a.dEven) - n(b.dEven)); c = { day, d: R.map((r) => iso(r.dEven)), v: R.map((r) => n(r.pClosing)), val: R.map((r) => n(r.qTotCap)) }; void kvSet(k, c); bad = 0; } catch { bad++; } if (c) out.push({ symbol: o.symbol, underlying: o.underlying, kind: o.kind, strike: o.strike, expiry: o.expiry, etf: o.etf, d: c.d, v: c.v, val: c.val }); say({ done: ++i }); });
  say({ label: "", done: 0, total: 0 }); return out;
}
/** حقیقی/حقوقی ۶۰ روز گذشته (برای روز اول که هنوز چیزی در گوشی ذخیره نشده) */
export async function clientHistory(ins: string): Promise<{ day: string; power: number | null; value: number; real_net: number }[]> {
  const j = await retry(`${B}/ClientType/GetClientTypeHistory/${ins}`, 25000);
  return ((j.clientType ?? []) as J[]).map((r) => { const s = String(r.recDate), b = n(r.buy_I_Value), x = n(r.sell_I_Value), nb = n(r.buy_I_Count), ns = n(r.sell_I_Count); return { day: `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`, power: nb && ns && x ? b / nb / (x / ns) : null, value: b + n(r.buy_N_Value), real_net: b - x }; }).sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-70);
}

/** شناوری و حجم مبنا؛ هفته‌ای یک بار. اگر نام فیلد عوض شده باشد null برمی‌گردد و در اپ «نرسید» نوشته می‌شود */
export async function info(ins: string): Promise<{ float: number | null; base: number | null }> {
  const k = "ii:" + ins, c = await kvGet<{ at: number; float: number | null; base: number | null }>(k); if (c && Date.now() - c.at < 7 * 864e5) return c;
  try { const j = (await getJson(`${B}/Instrument/GetInstrumentInfo/${ins}`, 12000)).instrumentInfo ?? {}, x = Number(j.kAjCapValCpsIdx), v = { float: Number.isFinite(x) && x > 0 && x <= 100 ? x / 100 : null, base: nz(j.baseVol) }; await kvSet(k, { at: Date.now(), ...v }); return v; } catch { return { float: null, base: null }; }
}
/** حقیقی و حقوقی روزانه؛ برای هر جلسه یک بار گرفته می‌شود */
export async function flows(ins: string): Promise<Awaited<ReturnType<typeof clientHistory>>> { const k = "cf:" + ins, day = settled(), c = await kvGet<{ day: string; v: Awaited<ReturnType<typeof clientHistory>> }>(k); if (c?.day === day) return c.v; try { const v = await clientHistory(ins); if (v.length) await kvSet(k, { day, v }); return v; } catch { return c?.v ?? []; } }
// ---------- کندل‌های داخل روز از ریز معاملات ----------
const ticksOf = (R: J[]): [number, number][] => R.filter((r) => !n(r.canceled) && n(r.pTran) > 0).sort((a, b) => n(a.hEven) - n(b.hEven) || n(a.nTran) - n(b.nTran)).map((r) => { const t = n(r.hEven); return [Math.floor(t / 10000) * 3600 + (Math.floor(t / 100) % 100) * 60 + (t % 100), n(r.pTran)]; });
/** کندل ۵ دقیقه یک روز گذشته؛ یک بار گرفته می‌شود و در گوشی می‌ماند. قیمت خام است */
async function dayBars(ins: string, day: string, alt = false): Promise<Bars | null> { const k = `m5:${ins}:${day}`, c = await kvGet<Bars>(k); if (c) return c; const q = `${ins}/${day.replace(/-/g, "")}`, T = alt ? snapsOf((await getJson(`${B}/ClosingPrice/GetClosingPriceHistory/${q}`, 30000)).closingPriceHistory ?? []) : ticksOf((await getJson(`${B}/Trade/GetTradeHistory/${q}/false`, 30000)).tradeHistory ?? []), b = candles(day, T, 5); if (!b.d.length) return null; if (day < today()) void kvSet(k, b); return b; }
/** منبع دوم: عکس‌های لحظه‌ای تابلو در طول روز؛ آخرین قیمت هر لحظه */
const snapsOf = (R: J[]): [number, number][] => R.filter((r) => n(r.pDrCotVal) > 0 && n(r.zTotTran) > 0 && n(r.hEven) >= 84500 && n(r.hEven) <= 180000).sort((a, b) => n(a.hEven) - n(b.hEven)).map((r) => { const t = n(r.hEven); return [Math.floor(t / 10000) * 3600 + (Math.floor(t / 100) % 100) * 60 + (t % 100), n(r.pDrCotVal)]; });
/** معاملات همین جلسه؛ بورس ممکن است وسط روز دیر یا خالی بدهد */
export async function nowBars(ins: string): Promise<Bars | null> { const T = ticksOf((await getJson(`${B}/Trade/GetTrade/${ins}`, 20000)).trade ?? []); return T.length ? candles(today(), T, 5) : null; }
/** هم‌مقیاس کردن کندل خام یک جلسه با کندل روزانه تعدیل‌شده */
const fit = (x: Bars, D: Bars, d: string): Bars => { const i = D.d.indexOf(d), k0 = D.h[i] / Math.max(...x.h), k = Math.abs(k0 - 1) < 0.02 ? 1 : k0, m = (a: number[]) => (k === 1 ? a : a.map((y) => y * k)); return { d: x.d, o: m(x.o), h: m(x.h), l: m(x.l), c: m(x.c) }; };
// ---------- انبار کندل ۵ دقیقه برای آزمون یک‌ساعته ----------
export type HProg = { on: boolean; done: number; total: number; hit: number; got: number; empty: number; from: number; stop: boolean; enough: number; slow: boolean; why: Record<string, number> };
export const hprog: HProg = { on: false, done: 0, total: 0, hit: 0, got: 0, empty: 0, from: 0, stop: false, enough: 0, slow: false, why: {} };
/** بلندترین بازه اخیر که دست‌کم سه‌چهارم جلسه‌هایش رسیده؛ کمتر از ۶۰ جلسه به کار آزمون نمی‌آید. L به ترتیب زمان */
export function usable(L: string[], has: (d: string) => boolean, min = 60): string[] { let lost = 0, best = 0; for (let k = 1; k <= L.length; k++) { if (!has(L[L.length - k])) lost++; if (k >= min && lost <= k * 0.25) best = k; } return best ? L.slice(-best) : []; }
/** چند جلسه هنوز در گوشی نیست */
export async function lacking(R: Row[], sessions: number): Promise<number> { const K = await kvKeys("m5:"); let c = 0; for (const r of R) for (const d of (bars(r.ins)?.d ?? []).filter((d) => d < today()).slice(-sessions)) if (!K.has(`m5:${r.ins}:${d}`)) c++; return c; }
/** ریز معاملات هر جلسه یک بار از بورس گرفته و در گوشی نگه داشته می‌شود؛ قطع و وصل شدن کار را از اول شروع نمی‌کند.
 *  بورس درخواست‌های پشت‌سرهم را محدود می‌کند؛ فاصله درخواست‌ها با هر خطا دو برابر و با هر موفقیت کمی کوتاه‌تر می‌شود. هر جلسه تا پنج بار، یک در میان از دو منبع؛ بعد از چند نمونه، منبع سریع‌تر اول پرسیده می‌شود.
 *  خطای شبکه هیچ‌وقت «روز بی‌داده» حساب نمی‌شود؛ فقط پاسخ خالی هر دو منبع برای سه سهم آن روز را کنار می‌گذارد. */
export async function hours(R: Row[], span: number | string, offline = false): Promise<{ H: Record<string, { m5: Bars; day: Bars }>; miss: number; want: number; lost: Record<string, string[]> }> {
  const S = R.map((r) => ({ s: r.symbol, ins: r.ins, D: bars(r.ins)!, L: typeof span === "string" ? bars(r.ins)!.d.filter((d) => d < today() && d >= span) : bars(r.ins)!.d.filter((d) => d < today()).slice(-span), got: new Map<string, Bars>() })), sessions = Math.max(0, ...S.map((x) => x.L.length)), jobs: [number, string][] = []; for (let k = 1; k <= sessions; k++) S.forEach((x, i) => { const d = x.L[x.L.length - k]; if (d) jobs.push([i, d]); });
  Object.assign(hprog, { on: true, done: 0, total: jobs.length, hit: 0, got: 0, empty: 0, from: Date.now(), stop: false, enough: S.length * 70, slow: false, why: {} }); const need: [number, string, number][] = [], tick = () => { if (hprog.done % 5 === 0 || hprog.done === hprog.total) say({}); };
  try {
    await pool(jobs, 24, async ([i, d]) => { const x = S[i], c = await kvGet<Bars>(`m5:${x.ins}:${d}`); if (c) { x.got.set(d, fit(c, x.D, d)); hprog.done++; hprog.hit++; tick(); } else need.push([i, d, 0]); }); need.sort((a, b) => (a[1] === b[1] ? a[0] - b[0] : a[1] < b[1] ? 1 : -1)); hprog.from = Date.now(); say({});
    const none = new Map<string, number>(); let gap = 150, next = 0, row = 0, busy = 0, at = 0, turn = 0; const spd = [[0, 0], [0, 0]], fast = () => (spd[0][0] >= 8 && spd[1][0] >= 8 ? +(spd[1][1] / spd[1][0] < spd[0][1] / spd[0][0]) : turn++ % 2); const slot = async () => { const t = Math.max(Date.now(), next); next = t + gap; await wait(t - Date.now()); };
    /* تلاش دوباره نزدیک می‌ماند تا وسط بازه سوراخ نشود */ const later = (j: (typeof need)[number]) => { need.splice(Math.min(need.length, at + 60), 0, j); };
    const one = async () => { while (!offline && !hprog.stop && row < 25) { const j = need[at]; if (!j) { if (!busy) return; await wait(150); continue; } at++; const [i, d, tries] = j, x = S[i]; if ((none.get(d) ?? 0) >= 3) { hprog.empty++; hprog.done++; tick(); continue; } busy++;
      try { await slot(); if (hprog.stop) return; const k = (fast() + tries) % 2, t0 = Date.now(), b = await dayBars(x.ins, d, k === 1); if (b) { spd[k][0]++; spd[k][1] += Date.now() - t0; } row = 0; gap = Math.max(120, gap * 0.97); hprog.slow = gap > 700; if (b) { x.got.set(d, fit(b, x.D, d)); hprog.got++; hprog.done++; } else if (tries >= 3) { none.set(d, (none.get(d) ?? 0) + 1); hprog.empty++; hprog.done++; } else later([i, d, tries + 1]); }
      catch (e) { row++; const m = (e as Error).name === "AbortError" ? "کندی پاسخ" : /^HTTP/.test((e as Error).message) ? (e as Error).message : "قطع اتصال"; hprog.why[m] = (hprog.why[m] ?? 0) + 1; gap = Math.min(3000, gap * 2); hprog.slow = gap > 700; next = Math.max(next, Date.now() + Math.min(15000, 1000 * row)); if (tries >= 4) hprog.done++; else later([i, d, tries + 1]); }
      finally { busy--; } tick(); } };
    await Promise.all(Array.from({ length: 4 }, one));
  } finally { hprog.on = false; say({}); }
  let miss = 0, want = 0; const H: Record<string, { m5: Bars; day: Bars }> = {}, lost: Record<string, string[]> = {}; for (const x of S) { const L = usable(x.L, (d) => x.got.has(d)); if (!L.length) continue; lost[x.s] = L.filter((d) => !x.got.has(d)); miss += L.filter((d) => !x.got.has(d)).length; want += L.length; H[x.s] = { day: x.D, m5: join(L.map((d) => { const b = x.got.get(d); if (b) return b; const i = x.D.d.indexOf(d); return { d: [d + " 09:00"], o: [x.D.o[i]], h: [x.D.h[i]], l: [x.D.l[i]], c: [x.D.c[i]] }; })) }; } return { H, miss, want, lost };
}
/** جلسه‌های داخل گوشی از یک روز به بعد، بدون دانلود؛ جای جلسه نرسیده یک کندل روزانه می‌نشیند */
export async function cached(ins: string, from: string): Promise<Bars> { const D = bars(ins); if (!D) throw new Error("تاریخچه این نماد هنوز نرسیده"); const L = await Promise.all(D.d.filter((d) => d >= from && d < today()).map(async (d) => { const c = await kvGet<Bars>(`m5:${ins}:${d}`), i = D.d.indexOf(d); return c ? fit(c, D, d) : { d: [d + " 09:00"], o: [D.o[i]], h: [D.h[i]], l: [D.l[i]], c: [D.c[i]] }; })); return join(L); }
export type Intra = { b: Bars; days: number; want: number; live: boolean; miss: string[] };
/** چند جلسه اخیر + امروز، هم‌مقیاس با کندل روزانه تعدیل‌شده */
export async function intraday(ins: string, days: number): Promise<Intra> { const D = bars(ins); if (!D) throw new Error("تاریخچه این نماد هنوز نرسیده"); const L = D.d.slice(-days), got = new Map<string, Bars>(); let bad = 0; let alt = false; const one = async (d: string) => { if (bad >= 6) return; try { const x = await dayBars(ins, d, alt); if (x) got.set(d, fit(x, D, d)); bad = 0; } catch { bad++; } }; await pool([...L].reverse(), 4, one); const again = L.filter((d) => !got.has(d)).reverse(); if (again.length) { await wait(1200); bad = 0; alt = true; await pool(again, 2, one); } const T = [...got].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((x) => x[1]); let live = false; if (isOpen() || (!Cal.isOff(today()) && parts().min > 540 && !got.has(today()))) { const x = await nowBars(ins).catch(() => null); if (x && !got.has(today())) { T.push(x); live = true; } } return { b: join(T), days: got.size, want: L.length, live, miss: L.filter((d) => !got.has(d)) }; }
// ---------- اردر فلو ----------
const sec = (x: unknown) => { const t = n(x); return Math.floor(t / 10000) * 3600 + (Math.floor(t / 100) % 100) * 60 + (t % 100); };
export function tapeOf(d: string, R: J[]): Tape { const L = R.filter((r) => !n(r.canceled) && n(r.pTran) > 0 && n(r.qTitTran) > 0).sort((a, b) => n(a.hEven) - n(b.hEven) || n(a.nTran) - n(b.nTran)); return { d, t: Uint32Array.from(L, (r) => sec(r.hEven)), p: Float64Array.from(L, (r) => n(r.pTran)), v: Float64Array.from(L, (r) => n(r.qTitTran)) }; }
/** معامله‌ها واقعاً مال همین کندل روزانه‌اند؟ سقف، کف و آخرین قیمت باید یکی باشد */
export const sameDay = (x: Tape, h: number, l: number, c: number): boolean => { if (x.t.length < 20) return false; const eq = (a: number, b: number) => Math.abs(a / b - 1) < 0.0005; return eq(x.p.reduce((a, b) => Math.max(a, b)), h) && eq(x.p.reduce((a, b) => Math.min(a, b)), l) && eq(x.p[x.p.length - 1], c); };
/** از عکس‌های لحظه‌ای تابلو: حجم هر ردیف، اضافه شدن حجم کل نسبت به عکس قبلی است */
export function roughOf(d: string, R: J[]): Tape { const L = R.filter((r) => n(r.pDrCotVal) > 0 && n(r.qTotTran5J) > 0 && n(r.hEven) >= 84500 && n(r.hEven) <= 180000).sort((a, b) => n(a.hEven) - n(b.hEven) || n(a.qTotTran5J) - n(b.qTotTran5J)), O: [number, number, number][] = []; let was = 0; for (const r of L) { const q = n(r.qTotTran5J); if (q > was) { O.push([sec(r.hEven), n(r.pDrCotVal), q - was]); was = q; } } return { d, rough: true, t: Uint32Array.from(O, (r) => r[0]), p: Float64Array.from(O, (r) => r[1]), v: Float64Array.from(O, (r) => r[2]) }; }
const TAPES = 3;
/** ریز معاملات فقط برای چند نماد آخر نگه داشته می‌شود تا حافظه گوشی پر نشود */
async function keepTapes(ins: string) { const was = lsGet<string[]>("tapes", []), L = [ins, ...was.filter((x) => x !== ins)]; lsSet("tapes", L.slice(0, TAPES)); for (const x of L.slice(TAPES)) await kvDel(await kvKeys(`tk:${x}:`)); }
export type Tapes = { X: Tape[]; k: Record<string, number>; miss: string[]; live: boolean; why: string };
/** معاملات چند جلسه اخیر، تازه‌ترین اول؛ هر جلسه یک بار دانلود می‌شود. each: بعد از هر جلسه صدا زده می‌شود و اگر false بدهد کار متوقف می‌شود */
export async function tapes(ins: string, days: number, each: (done: number, total: number) => boolean): Promise<Tapes> {
  const D = bars(ins); if (!D) throw new Error("تاریخچه این نماد هنوز نرسیده"); await keepTapes(ins); const L = D.d.filter((d) => d < today()).slice(-days).reverse(), got = new Map<string, Tape>(), empty = new Set<string>(); let done = 0, go = true, why = "", bad = 0;
  for (let round = 0; round < 3 && go; round++) { const need = L.filter((d) => !got.has(d)); if (!need.length) break; if (round) await wait(1000 * round); bad = 0; await pool(need, 3, async (d) => { if (!go || bad >= 6) return; const key = `tk:${ins}:${d}`; try { let x = await kvGet<Tape>(key); if (!x) { const R = ((await getJson(`${B}/Trade/GetTradeHistory/${ins}/${d.replace(/-/g, "")}/false`, 45000)).tradeHistory ?? []) as J[]; x = tapeOf(d, R); if (x.t.length) await kvSet(key, x); else why = R.length ? "بورس حجم معامله‌ها را نفرستاد" : "پاسخ بورس خالی بود"; } if (x.t.length) { got.set(d, x); done++; } else empty.add(d); bad = 0; } catch (e) { bad++; why = (e as Error).name === "AbortError" ? "کندی پاسخ بورس" : /^HTTP/.test((e as Error).message) ? (e as Error).message : "قطع اتصال با بورس"; } if (!each(done, L.length)) go = false; }); }
  // تازه‌ترین جلسه گاهی هنوز در بایگانی بورس نیست: اول معاملات زنده همان جلسه (اگر سقف و کف و آخرین قیمتش با کندل روزانه بخواند)، بعد عکس‌های لحظه‌ای تابلو
  for (const d of L.filter((d) => !got.has(d)).slice(0, 3)) { if (!go) break; const i = D.d.indexOf(d); if (d === L[0]) try { const x = tapeOf(d, ((await getJson(`${B}/Trade/GetTrade/${ins}`, 30000)).trade ?? []) as J[]); if (sameDay(x, D.h[i], D.l[i], D.c[i])) { got.set(d, x); await kvSet(`tk:${ins}:${d}`, x); continue; } } catch { /* منبع بعدی */ } try { const x = roughOf(d, ((await getJson(`${B}/ClosingPrice/GetClosingPriceHistory/${ins}/${d.replace(/-/g, "")}`, 30000)).closingPriceHistory ?? []) as J[]); if (x.t.length > 20) got.set(d, x); } catch { /* همان نرسیده می‌ماند */ } }
  const X = [...got.values()], k: Record<string, number> = {}; for (const x of X) { const i = D.d.indexOf(x.d), r = D.h[i] / x.p.reduce((a, b) => Math.max(a, b)); k[x.d] = Math.abs(r - 1) < 0.02 ? 1 : r; }
  const now = await nowTape(ins).catch(() => null); if (now) X.push(now); return { X: X.sort((a, b) => (a.d < b.d ? -1 : 1)), k, miss: L.filter((d) => !got.has(d)), live: !!now, why };
}
/** معاملات همین امروز؛ بیرون از روز کاری null */
export async function nowTape(ins: string): Promise<Tape | null> { if (Cal.isOff(today()) || parts().min < 540) return null; const x = tapeOf(today(), ((await getJson(`${B}/Trade/GetTrade/${ins}`, 30000)).trade ?? []) as J[]); return x.t.length ? x : null; }
/** کندل روزانه با حجم کل و خالص خرید حقیقی (داده رسمی بورس) */
export async function realDays(ins: string, count: number): Promise<{ L: Day[]; ok: boolean }> { const D = bars(ins); if (!D) return { L: [], ok: false }; const key = "rd:" + ins, s = settled(); let c = await kvGet<{ s: string; v: [string, number, number, number, number][] }>(key), ok = true; if (c?.s !== s) try { const v = (((await retry(`${B}/ClientType/GetClientTypeHistory/${ins}`, 25000)).clientType ?? []) as J[]).map((r): [string, number, number, number, number] => [iso(r.recDate), n(r.buy_I_Volume) + n(r.buy_N_Volume), n(r.buy_I_Value) + n(r.buy_N_Value), n(r.buy_I_Volume) - n(r.sell_I_Volume), n(r.buy_I_Value) - n(r.sell_I_Value)]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-400); if (v.length) { c = { s, v }; await kvSet(key, c); } else ok = false; } catch { ok = false; }
  const by = new Map((c?.v ?? []).map((x) => [x[0], x])), i0 = Math.max(0, D.d.length - count); return { ok, L: D.d.slice(i0).map((d, j) => { const i = i0 + j, r = by.get(d); return { d, o: D.o[i], h: D.h[i], l: D.l[i], c: D.c[i], vol: r?.[1] ?? null, val: r?.[2] ?? null, rv: r?.[3] ?? null, rw: r?.[4] ?? null }; }) }; }
/** آزمایش: آیا تاریخچه صف یک جلسه از گوشی می‌رسد؟ Q: بهترین خرید و فروش در طول روز. نام فیلدها هنوز روی پاسخ واقعی تأیید نشده، پس نمونه خام هم برمی‌گردد */
export async function bookDay(ins: string, d: string): Promise<{ n: number; Q: [number, number, number][]; ms: number; raw: string }> { const a = Date.now(), j = await getJson(`${B}/BestLimits/${ins}/${d.replace(/-/g, "")}`, 45000), R = (Object.values(j).find((x) => Array.isArray(x)) ?? []) as J[]; let b = 0, o = 0; const Q: [number, number, number][] = [];
  for (const r of R.filter((r) => n(r.number) === 1).sort((x, y) => n(x.hEven) - n(y.hEven) || n(x.refID) - n(y.refID))) { b = n(r.pMeDem); o = n(r.pMeOf); Q.push([sec(r.hEven), b, o]); } return { n: R.length, Q, ms: Date.now() - a, raw: R.length ? JSON.stringify(R[Math.floor(R.length / 2)]).slice(0, 400) : JSON.stringify(j).slice(0, 200) }; }
/** گزارش عیب‌یابی: پاسخ خام بورس برای چند نماد. فقط داده عمومی بازار؛ دارایی و کلید در آن نیست. */
export async function report(): Promise<string> {
  const out: string[] = [`parsis v5 ${new Date().toISOString()} day=${today()} min=${parts().min}`, `session=${status.session} source=${status.source} err=${status.error ?? "-"}`, `hist ok=${diag.ok} fail=${diag.fail} ${diag.error}`], cut = (x: unknown, k = 420) => JSON.stringify(x)?.slice(0, k) ?? "undefined";
  const go = async (t: string, u: string, f: (j: J) => unknown) => { const a = Date.now(); try { const j = await getJson(B + u, 30000); out.push(`${t} [${Date.now() - a}ms] ${cut(f(j))}`); } catch (e) { out.push(`${t} [${Date.now() - a}ms] ERROR ${(e as Error).message}`); } };
  await go("msg", "/Msg/GetMsgByFlow/0/5", (j) => ({ n: j.msg?.length, x: j.msg?.[0] })); out.push(`calendar off=${JSON.stringify(Cal.offInfo(today()))} marks=${JSON.stringify(marks())} notice=${JSON.stringify(notice)}`);
  let g: J | undefined, k: J | undefined;
  await go("watch", "/ClosingPrice/GetMarketWatch?market=0&industrialGroup=&paperTypes%5B0%5D=1&showTraded=false&withBestLimits=true", (j) => { const w = (j.marketwatch ?? []) as J[]; g = w.find((r) => norm(r.lva) === "عیار"); k = w.find((r) => norm(r.lva) === "فولاد"); return { n: w.length, stocks: w.filter((r) => isStock(r.insID)).length, navs: w.filter((r) => n(r.pRedTran) > 0).length, traded: w.filter((r) => n(r.qtc) > 0).length, mcap: w.filter((r) => n(r.ztd) > 0).length }; });
  out.push("عیار " + cut(g, 700), "فولاد " + cut(k, 700)); const day = (status.session ?? "").replace(/-/g, "");
  for (const [t, r] of [["عیار", g], ["فولاد", k]] as const) if (r) { const c = r.insCode; await go(t + " hist1", `/ClosingPrice/GetClosingPriceDailyList/${c}/2`, (j) => j.closingPriceDaily?.[1]); await go(t + " hist300", `/ClosingPrice/GetClosingPriceDailyList/${c}/300`, (j) => { const R = (j.closingPriceDaily ?? []) as J[]; return { keys: Object.keys(j), n: R.length, first: R[0], last: R[R.length - 1]?.dEven }; }); if (day) { await go(t + " flow", `/ClientType/GetClientTypeHistory/${c}/${day}`, (j) => j); await go(t + " flowAll", `/ClientType/GetClientTypeHistory/${c}`, (j) => ({ n: j.clientType?.length, x: j.clientType?.[0] })); } }
  if (k) { const c = k.insCode, s = (a: J[] | undefined) => ({ n: a?.length, first: a?.[0], last: a?.[a.length - 1] }); if (day) await go("ticks", `/Trade/GetTradeHistory/${c}/${day}/false`, (j) => s(j.tradeHistory)); if (day) await go("snaps", `/ClosingPrice/GetClosingPriceHistory/${c}/${day}`, (j) => s(j.closingPriceHistory)); await go("ticksNow", `/Trade/GetTrade/${c}`, (j) => s(j.trade)); }
  await go("options", "/Instrument/GetInstrumentOptionMarketWatch/1", (j) => ({ n: j.instrumentOptMarketWatch?.length, x: j.instrumentOptMarketWatch?.[0] }));
  if (mem) out.push(`rows=${mem.rows.length} value>0=${mem.rows.filter((r) => r.value > 0).length} liq>0=${mem.rows.filter((r) => (r.liq ?? 0) > 0).length} funds=${mem.rows.filter((r) => r.nav).length} fixed=${mem.rows.filter((r) => r.nav && classify(r.symbol, r.name) === "fixed").length} hist=${H.size} withLast=${[...H.values()].filter((c) => c.last).length} flow=${mem.rows.filter((r) => r.nb !== null).length}`);
  return out.join("\n\n");
}
