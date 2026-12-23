// قواعد بازار و فرمول‌های خالص (برگردان tse_rules.py و tse_core.py)
import { Num, logRet, ok, pos, rollSum, std } from "./math";
export type Fees = { buy: number; sell: number; oBuy: number; oSell: number; ex: number; tax: number };
export const FEES: Record<"stock" | "etf", Fees> = {
  stock: { buy: 0.003712, sell: 0.0088, oBuy: 0.001, oSell: 0.001, ex: 0.0005, tax: 0.005 },
  etf: { buy: 0.00116, sell: 0.0011875, oBuy: 0.001, oSell: 0.001, ex: 0.0005, tax: 0 },
};
/** کارمزد صندوق‌ها. منابع هم‌نظر نیستند (نرخ آبان ۱۴۰۴ دو برابر نرخ قبلی است) ⇒ پیش‌فرض نرخ بالاتر؛ کاربر از روی صورت‌حساب کارگزار عوضش می‌کند */
export type Tier = "high" | "low";
const FUND: Record<Tier, Record<"fixed" | "eq" | "mixed" | "cmd", { buy: number; sell: number }>> = { high: { fixed: { buy: 0.000375, sell: 0.000375 }, eq: { buy: 0.002245, sell: 0.0023 }, mixed: { buy: 0.001175, sell: 0.0012625 }, cmd: { buy: 0.0012, sell: 0.0012 } }, low: { fixed: { buy: 0.0001875, sell: 0.0001875 }, eq: { buy: 0.00116, sell: 0.0011875 }, mixed: { buy: 0.0006075, sell: 0.00066125 }, cmd: { buy: 0.0012, sell: 0.0012 } } };
export const fundFee = (cls: string, t: Tier = "high") => FUND[t][cls === "fixed" ? "fixed" : cls === "mixed" ? "mixed" : ["gold", "silver", "commodity"].includes(cls) ? "cmd" : "eq"];
export const GOLD = new Set(["عیار", "طلا", "کهربا", "زر", "گوهر", "مثقال", "جواهر", "آلتون", "نفیس", "ناب", "زریران", "مهرگلد", "زمرد", "زروان", "گلدا", "ریتون", "درخشان", "رزگلد", "درنا", "رز ترنج", "گنج", "میراث", "همیان", "قلک گلد", "جام طلا", "زرفام", "آتش", "نگین فارس", "زرگر", "امرالد", "قیراط", "لیان", "تابش", "دفینه", "گلدیس", "هیرا"]);
export const LEVERAGED = new Set(["اهرم", "توان", "کاریس"]);
export const annual = (r: number, days: number): Num => (r > -1 && days > 0 ? (1 + r) ** (365 / days) - 1 : null);
/** دامنه نوسان: اول سقف/کف خود نماد؛ وگرنه قاعده از ۱۴۰۵/۱۰/۰۱ (سهم ۵٪، اهرمی ۸٪) */
export function band(cls: "stock" | "lev", max?: Num, min?: Num): number {
  if (pos(max) && pos(min) && max > min) return (max - min) / (max + min);
  return cls === "lev" ? 0.08 : 0.05;
}
export const locked = (p: number, b: number, days: number) => p * (1 - b) ** days;

export function conversion(s: number, cBid: number, pAsk: number, k: number, days: number, f: Fees) {
  const cost = s * (1 + f.buy) + pAsk * (1 + f.oBuy) - cBid * (1 - f.oSell), payoff = k * (1 - f.ex - f.tax), ret = payoff / cost - 1;
  return { cost, payoff, ret, annual: annual(ret, days) };
}
export function callFinancing(s: number, cAsk: number, k: number, days: number) {
  if (s <= cAsk) return null;
  const ret = k / (s - cAsk) - 1; return { ret, annual: annual(ret, days), leverage_notional: s / cAsk };
}
export function coveredCall(s: number, cBid: number, k: number, days: number, f: Fees) {
  const cost = s * (1 + f.buy) - cBid * (1 - f.oSell), hit = k * (1 - f.ex - f.tax), max_ret = hit / cost - 1;
  return { cost, max_ret, max_annual: annual(max_ret, days), flat_ret: (s > k ? hit : s * (1 - f.sell)) / cost - 1, breakeven: cost / (1 - f.sell) };
}
export function realizedVols(lr: readonly Num[]) {
  const r = lr.filter(ok), w = rollSum(r, 5), sd = std(r), sw = std(w);
  if (!sd || sw == null) return { daily: null, weekly: null, vr: null };
  const daily = sd * Math.sqrt(245), weekly = sw * Math.sqrt(49); return { daily, weekly, vr: (weekly / daily) ** 2 };
}
export const buyerPower = (bv: Num, nb: Num, sv: Num, ns: Num): Num => (ok(bv) && pos(nb) && pos(ns) && pos(sv) ? bv / nb / (sv / ns) : null);
export const tomorrow = (close: number, last: number, b: number) => ({ up_room: (close * (1 + b)) / last - 1, down_room: (close * (1 - b)) / last - 1 });
export function sizeWithQueue(equity: number, risk: number, entry: number, stop: number, b: number, qDays: number, f: Fees) {
  const exit = locked(stop, b, qDays), loss = entry * (1 + f.buy) - exit * (1 - f.sell); return { exit, loss, qty: Math.floor((risk * equity) / loss) };
}
export function optionMargin(kind: "call" | "put", s: number, k: number, size = 1000) {
  const otm = Math.max(kind === "call" ? k - s : s - k, 0); return Math.ceil(Math.max((0.2 * s - otm) * size, 0.1 * k * size) / 100_000) * 100_000;
}
export const tabaee = (price: number, premium: number, exercise: number, days: number) => {
  const f = FEES.stock, cost = price * (1 + f.buy) + premium, guaranteed = (exercise * (1 - f.ex - f.tax)) / cost - 1; return { cost, guaranteed, annual: annual(guaranteed, days) };
};
export const vol60 = (px: readonly Num[]): Num => { const r = logRet(px).filter(ok); if (r.length <= 20) return null; const s = std(r.slice(-60)); return s == null ? null : s * Math.sqrt(245); };
