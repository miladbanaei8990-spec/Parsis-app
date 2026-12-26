// برای هر آپشن دو چیز: چند درصد سود می‌دهد، و دارایی پایه چند درصد خلاف برود و هنوز ضرر نشود. همه در سررسید و پس از کارمزد.
import type { Num } from "./math"; import type { Idea } from "./optdesk"; import type { Strat } from "./strategies";
/** down/up: جای خطا به افت و رشد (کسر؛ Infinity یعنی هر مقدار). needUp/needDown: وقتی الان در ضرر است، نزدیک‌ترین حرکت لازم. max: null یعنی بی‌سقف */
export type Cushion = { ua: string; days: number; safe: boolean; down: number; up: number; needUp: Num; needDown: Num; flat: number; max: Num; loss: number; month: Num; usual: Num };
function make(ua: string, S: number, days: number, flat: number, be: number[], max: Num, loss: number, vol: Num, locked = false): Cushion {
  const lo = be.filter((b) => b < S).sort((a, b) => b - a)[0], hi = be.filter((b) => b >= S).sort((a, b) => a - b)[0], safe = locked || flat >= 0, m = days > 0 && flat > -1 ? (1 + flat) ** (30 / days) - 1 : null; return { ua, days, safe, down: safe ? (locked || !lo ? Infinity : 1 - lo / S) : 0, up: safe ? (locked || !hi ? Infinity : hi / S - 1) : 0, needUp: safe || !hi ? null : hi / S - 1, needDown: safe || !lo ? null : 1 - lo / S, flat, max, loss, month: m, usual: vol && days > 0 ? vol * Math.sqrt(days / 365) : null };
}
/** کسی که فقط اختیار خریده می‌تواند اعمال نکند؛ بیشتر از پول پرداختی نمی‌بازد */
export const floorOf = (legs: { side: number; what: string }[]) => legs.every((l) => l.side > 0 && l.what !== "ua") ? -1 : -Infinity;
/** پول لازم اگر در سررسید کال‌های خریده اعمال شوند یا پوت‌های فروخته به تو واگذار شوند (ریال)؛ هر دو با هم پیش نمی‌آید */
export const cashDue = (x: Pick<Idea, "legs" | "units" | "size">): number => { const sum = (w: "call" | "put", side: number) => x.legs.reduce((s, l) => s + (l.what === w && l.side === side ? l.qty * l.strike : 0), 0) * x.units * x.size; return Math.max(sum("call", 1), sum("put", -1)); };
/** بیشترین زیان به ریال، بدون اعمال بی‌صرفه */
export const lossOf = (x: Idea): number => Math.min(x.maxLoss, (x.soft ?? Infinity) * x.capital);
/** سود با قیمت ثابت از نمودار سررسید خوانده می‌شود */
const atSpot = (c: [number, number, number][], S: number): Num => { for (let i = 1; i < c.length; i++) if (c[i - 1][0] <= S && c[i][0] >= S) { const [a, b] = [c[i - 1], c[i]], k = b[0] > a[0] ? (S - a[0]) / (b[0] - a[0]) : 0; return a[1] + k * (b[1] - a[1]); } return null; };
export const ofIdea = (x: Idea): Cushion => { const fl = floorOf(x.legs), flat = Math.max(fl, x.unchanged !== null && Number.isFinite(x.unchanged) ? x.unchanged / 100 : (atSpot(x.curve, x.spot) ?? -x.maxLoss) / x.capital); return make(x.underlying, x.spot, x.days, flat, x.be, x.maxProfit === null ? null : x.maxProfit / x.capital, Math.min(-fl, x.maxLoss / x.capital), x.hv, x.key === "conversion" && flat >= 0); };
export const ofStrat = (x: Strat): Cushion => make(x.underlying, x.spot, x.days, Math.max(floorOf(x.legs), x.flat / x.capital), x.even, x.max_gain === null ? null : x.max_gain / x.capital, Math.min(-floorOf(x.legs), -x.max_loss / x.capital), null);
const p = (x: number) => `${(x * 100).toLocaleString("fa-IR", { maximumFractionDigits: 1 })}٪`;
/** یک جمله؛ خلاف جهت چقدر جا داری */
export function cushionText(c: Cushion): { t: string; tone: "up" | "gold" | "dn" } {
  if (c.safe) { const d = Number.isFinite(c.down), u = Number.isFinite(c.up), room = Math.min(c.down, c.up), tone = room < (c.usual ?? 0.08) * 0.35 ? "gold" : "up"; return { tone, t: !d && !u ? `${c.ua} هر طرف برود، ضرر نمی‌کنی` : d && u ? `از ${p(c.down)} افت تا ${p(c.up)} رشد ${c.ua}، ضرر نمی‌کنی` : d ? `تا ${p(c.down)} افت ${c.ua} هم ضرر نمی‌کنی` : `تا ${p(c.up)} رشد ${c.ua} هم ضرر نمی‌کنی` }; }
  const n = [c.needUp !== null ? `${p(c.needUp)} رشد` : "", c.needDown !== null ? `${p(c.needDown)} افت` : ""].filter(Boolean); return { tone: "dn", t: n.length ? `جای خطا ندارد؛ برای ضرر نکردن دست‌کم ${n.join(" یا ")} لازم است` : "در هیچ قیمتی سود نمی‌دهد" };
}
/** آپشنی که الان داری: نسبت به پولی که خودت دادی یا گرفتی */
export function heldCushion(a: { kind: "call" | "put"; side: 1 | -1; strike: number; price: number; spot: number; ex: number; tax: number; sell: number; buy: number; fee: number }): { be: number; room: number; dir: "down" | "up" } {
  const call = a.kind === "call", paid = a.price * (a.side > 0 ? 1 + a.fee : 1 - a.fee), be = a.side > 0 ? (call ? (a.strike * (1 + a.ex) + paid) / (1 - a.sell) : (a.strike * (1 - a.ex - a.tax) - paid) / (1 + a.buy)) : call ? a.strike + paid : a.strike - paid, dir = call === a.side > 0 ? "down" : "up"; return { be, dir, room: dir === "down" ? 1 - be / a.spot : be / a.spot - 1 };
}
