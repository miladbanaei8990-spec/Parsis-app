// ثبت اجرای واقعی یک پیشنهاد در سبد؛ هر ثبت کامل برگشت‌پذیر است (تیک اشتباهی) و ویرایش = برگشت + ثبت دوباره.
import type { Level } from "./alerts";
import type { Num } from "./math";
import type { Item } from "./plan";
import type { Position } from "./types";
export type FLine = { symbol: string; kind: Position["kind"]; cls: string; side: 1 | -1; qty: number; price: number; size: number };
export type Guarded = { symbol: string; ins?: string; dn: number | null; up: number | null; short: boolean; near: number };
export type Fill = { id: number; day: string; plan: number; item: string; act: Item["act"]; title: string; lines: FLine[]; before: Position[]; after: Position[]; cash: number; stop: Num; target: Num; near: number; ins?: string; guard?: Guarded };
export type Book = { P: Position[]; cash: number };
export type FeeOf = (kind: string, cls: string | undefined, side: number) => number;
const f = (x: number) => x.toLocaleString("fa-IR");
export function linesOf(i: Item, price?: Num): FLine[] {
  if (i.act !== "option") return [{ symbol: i.symbol, kind: i.kind === "stock" ? "stock" : i.kind === "gold" ? "gold" : "fund", cls: i.kind === "fund" ? "equity" : i.kind, side: i.act === "sell" ? -1 : 1, qty: i.units, price: Math.round(price || i.ref), size: 1 }];
  const m = new Map<string, FLine>(); for (const l of i.legs ?? []) { const k = l.symbol + l.side, o = m.get(k); if (o) o.qty += i.units; else if (l.ua) m.set(k, { symbol: l.symbol, kind: i.uaKind === "stock" ? "stock" : i.uaKind === "gold" ? "gold" : "fund", cls: i.uaKind === "fund" ? "equity" : i.uaKind ?? "stock", side: l.side, qty: i.units * (i.idea?.size ?? 1000), price: Math.round(l.price), size: 1 }); else m.set(k, { symbol: l.symbol, kind: "option", cls: "option", side: l.side, qty: i.units, price: Math.round(l.price), size: 1000 }); } return [...m.values()];
}
export function apply(b: Book, L: FLine[], fee: FeeOf, day: string, stop: Num, target: Num, note: string): { b: Book; before: Position[]; after: Position[]; cash: number } {
  if (!L.length) throw new Error("این پیشنهاد جزئیات کافی برای ثبت ندارد؛ برنامه را بازسازی کن."); let P = [...b.P], cash = 0, id = Math.max(Date.now(), ...P.map((p) => p.id)); const before: Position[] = [], after: Position[] = [];
  for (const l of L) {
    if (!(l.qty > 0) || !(l.price > 0) || !Number.isFinite(l.qty * l.price)) throw new Error("تعداد و قیمت باید بیشتر از صفر باشد."); const v = l.qty * l.size * l.price; cash -= l.side * v * (1 + l.side * fee(l.kind, l.cls, l.side));
    if (l.side > 0 || l.kind === "option") { const p: Position = { id: ++id, symbol: l.symbol, kind: l.kind, cls: l.cls, side: l.side, qty: l.qty, size: l.size, price: l.price, opened: day, stop: l.kind === "option" || L.length > 1 ? null : stop, target: l.kind === "option" || L.length > 1 ? null : target, note, status: "open" }; P.push(p); after.push(p); continue; }
    // فروش: از قدیمی‌ترین خرید همان نماد
    const lots = P.filter((p) => p.symbol === l.symbol && p.status === "open" && p.side > 0 && p.kind !== "option").sort((x, y) => (x.opened < y.opened ? -1 : x.opened > y.opened ? 1 : x.id - y.id)), have = lots.reduce((s, p) => s + p.qty, 0); if (l.qty > have) throw new Error(have ? `فقط ${f(have)} واحد ${l.symbol} در سبدت ثبت شده.` : `${l.symbol} در سبدت ثبت نشده؛ اول در «دارایی من» ثبتش کن.`);
    let left = l.qty; for (const p of lots) { if (left <= 0) break; const q = Math.min(left, p.qty); left -= q; before.push(p); const done: Position = { ...p, id: q === p.qty ? p.id : ++id, qty: q, status: "closed", close_price: l.price, closed: day }, rest = q < p.qty ? [{ ...p, qty: p.qty - q }] : []; after.push(done, ...rest); P = [...P.filter((x) => x.id !== p.id), ...rest, done]; }
  }
  return { b: { P, cash: b.cash + cash }, before, after, cash };
}
/** اگر بعد از ثبت، همان دارایی دوباره خرید و فروش شده باشد برگشت خودکار حساب را خراب می‌کند ⇒ خطا */
export function undo(b: Book, x: Fill): Book {
  const now = new Map(b.P.map((p) => [p.id, p])); for (const a of x.after) { const c = now.get(a.id); if (!c || c.qty !== a.qty || c.status !== a.status) throw new Error(`${a.symbol} بعد از این ثبت دوباره تغییر کرده؛ اول معامله بعدی‌اش را حذف کن.`); }
  const ids = new Set(x.after.map((a) => a.id)); return { P: [...b.P.filter((p) => !ids.has(p.id)), ...x.before.map((p) => { const c = now.get(p.id); return c?.status === "open" ? { ...p, stop: c.stop, target: c.target } : p; })], cash: b.cash - x.cash };
}
/** سطح‌های هشدار بعد از ثبت‌ها: پیشنهاد انجام‌شده ساکت می‌شود، دارایی تازه نگهبان می‌گیرد، فروخته‌شده حذف می‌شود */
export function levelsNow(base: Level[], planAt: number, F: Fill[], P: Position[]): Level[] {
  const done = new Set(F.filter((x) => x.plan === planAt).map((x) => x.item)), open = P.filter((p) => p.status === "open" && p.side > 0 && p.kind !== "option"), old = new Map(base.map((l) => [l.id, l])), out: Level[] = base.filter((l) => !l.id.startsWith("pos:") && !done.has(l.id)), by = new Map(F.flatMap((x) => x.after.map((a) => [a.id, x] as [number, Fill])));
  for (const p of open) { const l = old.get(`pos:${p.id}`), x = by.get(p.id), dn = p.stop ?? l?.dn ?? null, up = p.target ?? l?.up ?? null; if (dn === null && up === null) continue; out.push({ id: `pos:${p.id}`, s: p.symbol, ins: l?.ins ?? x?.ins ?? base.find((q) => q.s === p.symbol)?.ins, dn, dnL: "حد ضرر", up, upL: "هدف", in: null, inL: "", near: l?.near ?? x?.near ?? 0.01, from: 540, till: p.kind === "gold" ? 1080 : 750 }); }
  const live = new Set(P.filter((p) => p.status === "open").map((p) => p.id)); for (const x of F) if (x.guard && x.after.some((a) => live.has(a.id))) { const g = x.guard; out.push({ id: `pos:opt${x.id}`, s: g.symbol, ins: g.ins, dn: g.dn, dnL: g.short ? `هدف ${x.title}` : `حد ضرر ${x.title}`, up: g.up, upL: g.short ? `حد ضرر ${x.title}` : `هدف ${x.title}`, in: null, inL: "", near: g.near, from: 540, till: 750 }); }
  return out;
}
/** سود قطعی معامله‌های بسته، پس از کارمزد دو طرف */
export const realized = (p: Position, fee: FeeOf) => { const k = p.qty * p.size, c = p.close_price ?? 0; return p.side * k * (c - p.price) - k * p.price * fee(p.kind, p.cls, p.side) - k * c * fee(p.kind, p.cls, -p.side); };
