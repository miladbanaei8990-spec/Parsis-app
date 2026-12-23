// منطق هشدار: یک تابع خالص که هم داخل اپ و هم در پایشگر ابری اجرا می‌شود.
export type Level = { id: string; s: string; ins?: string; dn: number | null; dnL: string; up: number | null; upL: string; in: [number, number] | null; inL: string; near: number; till: number; from: number };
export type Ev = { key: string; title: string; body: string; urgent: boolean; silent?: boolean };
const f = (x: number) => Math.round(x).toLocaleString("fa-IR");
/** min: دقیقه از نیمه‌شب تهران. از هر سطح و مرحله در روز فقط یک هشدار (کلید یکتا را فراخواننده نگه می‌دارد) */
export function check(L: Level, price: number, min: number): Ev[] {
  if (!(price > 0) || min < L.from || min > L.till) return []; const out: Ev[] = [], add = (k: string, title: string, body: string, urgent: boolean) => out.push({ key: `${L.id}:${k}`, title, body, urgent });
  if (L.dn !== null) { if (price <= L.dn) add("dn:hit", `${L.s}: ${L.dnL}`, `قیمت ${f(price)} شد و به ${f(L.dn)} رسید.`, true); else if (price <= L.dn * (1 + L.near)) add("dn:near", `${L.s} نزدیک ${L.dnL}`, `قیمت ${f(price)}، ${L.dnL} ${f(L.dn)}.`, false); }
  if (L.up !== null) { if (price >= L.up) add("up:hit", `${L.s}: ${L.upL}`, `قیمت ${f(price)} شد و به ${f(L.up)} رسید.`, true); else if (price >= L.up * (1 - L.near)) add("up:near", `${L.s} نزدیک ${L.upL}`, `قیمت ${f(price)}، ${L.upL} ${f(L.up)}.`, false); }
  if (L.in && price >= L.in[0] && price <= L.in[1]) add("in", `${L.s}: ${L.inL}`, `قیمت ${f(price)}، بازه ${f(L.in[0])} تا ${f(L.in[1])}.`, false);
  if (L.in && (price < L.in[0] || price > L.in[1])) out.push({ key: `${L.id}:out`, title: "", body: "", urgent: false, silent: true });
  return out;
}
/** حافظه هشدارهای امروز؛ رسیدن، هشدار «نزدیک» همان سطح را هم می‌بندد */
export function fresh(E: Ev[], sent: Set<string>): Ev[] { return E.filter((e) => { if (sent.has(e.key)) return false; if (e.silent) { sent.add(e.key); return false; }
  // بازه فقط وقتی خبر دارد که قیمت از بیرون واردش شود؛ اگر از اول داخل بوده، برنامه صبح گفته است
  if (e.key.endsWith(":in") && !sent.has(e.key.replace(/:in$/, ":out"))) return false; if (e.key.endsWith(":near") && sent.has(e.key.replace(":near", ":hit"))) return false; sent.add(e.key); return true; }); }
export const tehran = (d = new Date()) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value])), day = `${p.year}-${p.month}-${p.day}`; return { day, min: +p.hour * 60 + +p.minute, dow: new Date(day + "T00:00:00Z").getUTCDay() }; };
export type Due = { id: string; day: string; title: string; body: string; urgent: boolean };
/** base: ارزش معمول روزانه هر نماد (میلیون ریال)، mine: نمادهای خودم، due: خبرهای تاریخ‌دار مثل سررسید آپشن */
export type Extra = { base?: Record<string, number>; mine?: string[]; due?: Due[]; pulse?: string; zones?: Level[]; off?: { day: string; off: boolean; text: string }[] };
export type Sync = { v: 1; day: string; title: string; body: string; levels: Level[] } & Extra;
