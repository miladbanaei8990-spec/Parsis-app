// استراتژی‌های چندپایه: همه ترکیب‌های قابل ساخت با سفارش واقعی، سنجیده با توزیع واقعی خود دارایی (نه نرمال).
// رانش قیمت = درآمد ثابت (هیچ پیش‌بینی صعود یا نزولی در آن نیست) ⇒ ارزش انتظاری مثبت فقط از گران یا ارزان بودن خود اختیارها می‌آید.
import { Num, Series, logRet, mean, median, ok, pos, std } from "./math";
import { FEES, Fees, optionMargin } from "./rules";
import { capacity } from "./options";
import { rng } from "./allocate";
import type { Opt } from "./types";
const MAXSP = 0.15;
export type SLeg = { side: 1 | -1; what: "ua" | "call" | "put"; symbol: string; strike: number; price: number };
export type Outlook = "صعودی" | "خنثی" | "نزولی" | "پرنوسان";
export const EVID: Record<string, string> = {
  "کاوردکال": "بک‌تست پارسیس: در بازار خنثی از مبنا بدتر (t = −6.9)؛ فقط وقتی اختیار گران است معنی دارد", "کالر": "بک‌تست پارسیس (قیمت مدل): مزیت کوچک مثبت (t = 5.6)", "اسپرد صعودی": "آزمون پارسیس با قیمت واقعی: بدون مزیت (t = −0.8)", "اسپرد نزولی": "بک‌تست پارسیس: زیان‌ده (t = −7.4)",
  "فروش پوت": "بیشتر وقت‌ها سود کوچک، گاهی زیان خیلی بزرگ؛ با چند روز صف فروش راه خروج نداری. فقط اگر حاضری دارایی را به قیمت اعمال بخری",
};
export type Strat = { name: string; view: Outlook; underlying: string; days: number; legs: SLeg[]; net: number; margin: number; capital: number; ev: number; ev_pct: number; ev_annual: number; pop: number; worst: number; worst_pct: number; max_gain: Num; max_loss: number; even: number[]; flat: number; spot: number; capacity: Num; ivr: Num; score: number; est: boolean };

export type Dist = { S: number; days: number; ST: number[]; vol: number };
/** نمونه‌برداری بلوکی از بازده‌های واقعی، با نوسانِ پیش‌بینی‌شده و میانگین برابر نرخ درآمد ثابت */
export function dist(h: Series, S: number, days: number, rf: number, seed = 7, N = 1000): Dist | null {
  const r = logRet(h.v.slice(-750)).filter(ok); if (r.length < 120) return null; const m = mean(r)!, sd = std(r)!; if (!(sd > 0.002)) return null;
  let v = std(r.slice(0, 60))! ** 2; for (const x of r) v = 0.95 * v + 0.05 * (x - m) ** 2; const f = Math.sqrt(0.6 * v + 0.4 * std(r.slice(-250))! ** 2), k = f / sd, H = Math.max(1, Math.round((days * 245) / 365)), u = rng(seed), X: number[] = [];
  for (let i = 0; i < N; i++) { let s = 0, j = 0; for (let t = 0; t < H; t++) { j = t % 10 === 0 ? Math.floor(u() * r.length) : (j + 1) % r.length; s += (r[j] - m) * k; } X.push(Math.exp(s)); }
  const c = (S * (1 + rf) ** (days / 365)) / mean(X)!; return { S, days, ST: X.map((x) => x * c), vol: f * Math.sqrt(245) };
}
/** ارزش نقدی همه پایه‌ها در سررسید، پس از کارمزد اعمال و مالیات؛ اعمال سهم زیر آپشن پوشش‌داده‌شده یک بار حساب می‌شود */
export function payoff(legs: SLeg[], s: number, f: Fees): number {
  const net = 1 - f.ex - f.tax, ua = legs.some((l) => l.what === "ua"), sc = ua ? legs.find((l) => l.what === "call" && l.side < 0) : undefined, lp = ua ? legs.find((l) => l.what === "put" && l.side > 0) : undefined; let v = 0;
  if (ua) v += sc && s > sc.strike ? sc.strike * net : lp && lp.strike * net > s * (1 - f.sell) ? lp.strike * net : s * (1 - f.sell);
  for (const l of legs) { if (l.what === "ua" || l === sc || l === lp) continue; v += l.what === "call" ? (l.side > 0 ? Math.max(0, s * (1 - f.sell) - l.strike * (1 + f.ex)) : s > l.strike ? -(s * (1 + f.buy) - l.strike * net) : 0) : l.side > 0 ? Math.max(0, l.strike * net - s * (1 + f.buy)) : s < l.strike ? -(l.strike * (1 + f.ex) - s * (1 - f.sell)) : 0; }
  return v;
}
export function evaluate(name: string, view: Outlook, underlying: string, legs: SLeg[], d: Dist, rf: number, f: Fees, cap: Num, iv: Num, est: boolean): Strat {
  const ua = legs.some((l) => l.what === "ua"), net = legs.reduce((s, l) => s + l.side * l.price * (1 + l.side * (l.what === "ua" ? f.buy : l.side > 0 ? f.oBuy : f.oSell)), 0);
  // پوشش: کال فروخته زیر دارایی یا کال خریده با اعمال پایین‌تر وجه تضمین نمی‌خواهد؛ بقیه فروش‌ها می‌خواهد
  const raw = legs.filter((l) => l.side < 0 && l.what !== "ua" && !(l.what === "call" && ua)).reduce((s, l) => s + optionMargin(l.what as "call" | "put", d.S, l.strike) / 1000, 0); let margin = raw;
  // فروش‌هایی که پایه خریده زیان‌شان را می‌بندد: وجه تضمین از بیشترین زیان ممکن بیشتر نمی‌شود
  if (raw && legs.some((l) => l.side > 0 && l.what !== "ua")) { const G0 = Array.from({ length: 60 }, (_, i) => payoff(legs, d.S * (0.1 + i * 0.05), f) - net), low = Math.min(...G0), bounded = Math.abs(G0[59] - G0[58]) < d.S * 2e-3 || G0[59] > G0[58]; if (bounded) margin = Math.min(raw, Math.max(-low - Math.max(net, 0), 0)); }
  const capital = Math.max(net, 0) + margin, PL = d.ST.map((s) => payoff(legs, s, f) - net), carry = capital * ((1 + rf) ** (d.days / 365) - 1), ev = mean(PL)! - carry, sorted = [...PL].sort((a, b) => a - b), worst = mean(sorted.slice(0, Math.max(1, Math.floor(PL.length * 0.05))))!;
  const grid = Array.from({ length: 241 }, (_, i) => d.S * (0.2 + i * 0.01)), G = grid.map((s) => payoff(legs, s, f) - net), up = G[240] - G[239] > d.S * 1e-4, even: number[] = []; for (let i = 1; i < G.length; i++) if (G[i - 1] < 0 !== G[i] < 0) even.push(grid[i - 1] + ((grid[i] - grid[i - 1]) * -G[i - 1]) / (G[i] - G[i - 1]));
  return { name, view, underlying, days: d.days, legs, net, margin, capital, ev, ev_pct: ev / capital, ev_annual: (ev / capital) * (365 / d.days), pop: PL.filter((x) => x > 0).length / PL.length, worst, worst_pct: worst / capital, max_gain: up ? null : Math.max(...G), max_loss: Math.min(...G), even, flat: payoff(legs, d.S, f) - net, spot: d.S, capacity: cap, ivr: iv ? iv / d.vol : null, // دنباله کم‌احتمال ولی سنگین (مثل فروش پوت) با زیان در حرکت ۳۰٪ هم سنجیده می‌شود، نه فقط بدترین ۵٪
    score: ev / Math.max(-worst, 0.35 * -Math.min(0, ...[0.7, 1.3].map((k) => payoff(legs, d.S * k, f) - net)), capital * 0.02), est };
}
const good = (o: Opt) => pos(o.bid) && pos(o.ask) && o.ask >= o.bid && (o.ask - o.bid) / ((o.ask + o.bid) / 2) <= MAXSP && o.value > 0;
const leg = (o: Opt, side: 1 | -1): SLeg => ({ side, what: o.kind, symbol: o.symbol, strike: o.strike, price: side > 0 ? o.ask! : o.bid! });
const cap = (L: [Opt, 1 | -1][]) => capacity(...L.map(([o, s]) => (s > 0 ? o.askVol : o.bidVol)));

type Vols = Map<string, { iv: number[]; vol: number }>;
export type Scan = { rows: Strat[]; vols: { underlying: string; iv: number; vol: number; ratio: number }[]; tried: number; underlyings: number };
/** همه ترکیب‌های قابل ساخت، بدون گلچین */
export function combos(all: Opt[], hist: Record<string, Series>, rf: number, N = 1000): { out: Strat[]; vols: Vols; tried: number } {
  const G = new Map<string, Opt[]>(); for (const o of all) if (o.days_left >= 10 && o.days_left <= 130 && good(o) && hist[o.underlying]) { const k = `${o.underlying}|${o.days_left}`; (G.get(k) ?? G.set(k, []).get(k)!).push(o); }
  const out: Strat[] = [], vols: Vols = new Map(); let tried = 0;
  for (const g of G.values()) {
    const o0 = g[0], S = pos(o0.uaAsk) ? o0.uaAsk : o0.spot, f = FEES[o0.etf ? "etf" : "stock"], d = dist(hist[o0.underlying], S, o0.days_left, rf, 7, N); if (!d) continue;
    const near = (o: Opt) => o.strike >= 0.75 * S && o.strike <= 1.3 * S, C = g.filter((o) => o.kind === "call" && near(o)).sort((a, b) => a.strike - b.strike), P = g.filter((o) => o.kind === "put" && near(o)).sort((a, b) => a.strike - b.strike), ivs = [...C, ...P].filter((o) => Math.abs(o.strike / S - 1) < 0.12).map((o) => o.iv).filter(pos), iv = median(ivs), est = o0.uaBlocked, ua: SLeg = { side: 1, what: "ua", symbol: o0.underlying, strike: 0, price: S }, V = vols.get(o0.underlying) ?? { iv: [], vol: d.vol }; if (iv) V.iv.push(iv); vols.set(o0.underlying, V);
    const add = (n: string, v: Outlook, L: [Opt, 1 | -1][], withUa = false) => { tried++; const x = evaluate(n, v, o0.underlying, [...(withUa ? [ua] : []), ...L.map(([o, s]) => leg(o, s))], d, rf, f, cap(L), iv, est); if (x.capital > 0.01 * S && x.max_loss < 0 && Number.isFinite(x.score)) out.push(x); };
    for (const c of C) if (c.strike >= 0.95 * S) add("کاوردکال", "خنثی", [[c, -1]], true);
    for (const p of P) { if (p.strike <= 1.05 * S) add("پوت محافظ", "صعودی", [[p, 1]], true); if (p.strike <= S) add("فروش پوت", "خنثی", [[p, -1]]); for (const c of C) if (c.strike > Math.max(p.strike, S * 1.02) && p.strike <= S * 1.02) add("کالر", "خنثی", [[p, 1], [c, -1]], true); }
    for (let i = 0; i < C.length; i++) for (let j = i + 1; j < C.length; j++) { add("اسپرد صعودی", "صعودی", [[C[i], 1], [C[j], -1]]); for (let k = j + 1; k < C.length; k++) if (Math.abs(C[k].strike + C[i].strike - 2 * C[j].strike) < 0.02 * S) add("پروانه", "خنثی", [[C[i], 1], [C[j], -1], [C[j], -1], [C[k], 1]]); }
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) { add("اسپرد نزولی", "نزولی", [[P[j], 1], [P[i], -1]]); add("اسپرد پوت بستانکار", "صعودی", [[P[j], -1], [P[i], 1]]); if (P[j].strike <= 1.02 * S) add("نسبتی معکوس پوت", "نزولی", [[P[j], -1], [P[i], 1], [P[i], 1]]); for (let k = j + 1; k < P.length; k++) if (Math.abs(P[k].strike + P[i].strike - 2 * P[j].strike) < 0.02 * S) add("پروانه پوت", "خنثی", [[P[i], 1], [P[j], -1], [P[j], -1], [P[k], 1]]); }
    for (let i = 0; i < C.length; i++) { if (Math.abs(C[i].strike / S - 1) < 0.15) add("خرید کال", "صعودی", [[C[i], 1]]); for (let j = i + 1; j < C.length; j++) { add("اسپرد کال بستانکار", "نزولی", [[C[i], -1], [C[j], 1]]); if (C[i].strike >= 0.98 * S) add("نسبتی معکوس کال", "صعودی", [[C[i], -1], [C[j], 1], [C[j], 1]]); } }
    for (const p of P) if (Math.abs(p.strike / S - 1) < 0.15) add("خرید پوت", "نزولی", [[p, 1]]);
    for (const c of C) for (const p of P) { if (c.strike === p.strike && Math.abs(c.strike / S - 1) < 0.08) { add("استرادل خرید", "پرنوسان", [[c, 1], [p, 1]]); add("استرپ (دو کال، یک پوت)", "پرنوسان", [[c, 1], [c, 1], [p, 1]]); add("استریپ (یک کال، دو پوت)", "پرنوسان", [[c, 1], [p, 1], [p, 1]]); } else if (c.strike > S && p.strike < S && c.strike / S < 1.15 && p.strike / S > 0.85) { add("استرانگل خرید", "پرنوسان", [[c, 1], [p, 1]]); add("ریسک ریورسال", "صعودی", [[p, -1], [c, 1]]); const c2 = C.find((x) => x.strike > c.strike); if (c2) add("جید لیزارد", "خنثی", [[p, -1], [c, -1], [c2, 1]]); const cw = C.find((x) => x.strike > c.strike), pw = [...P].reverse().find((x) => x.strike < p.strike); if (cw && pw) add("کندور آهنی", "خنثی", [[p, -1], [pw, 1], [c, -1], [cw, 1]]); } }
  }
  return { out, vols, tried };
}
export function scan(all: Opt[], hist: Record<string, Series>, rf: number): Scan {
  const { out, vols, tried } = combos(all, hist, rf);
  // پرت‌ها: مازاد سالانه بیش از ۸۰٪ قیمت خود دارایی تقریباً همیشه قیمت کهنه است، نه فرصت
  const ok_ = out.filter((x) => x.ev > 0 && (x.ev / x.spot) * (365 / x.days) < 0.8).sort((a, b) => b.score - a.score), seen = new Map<string, number>(), rows = ok_.filter((x) => { const k = x.name + x.underlying, n = seen.get(k) ?? 0; seen.set(k, n + 1); return n < 1; }).slice(0, 60);
  return { rows, tried, underlyings: vols.size, vols: [...vols].flatMap(([underlying, v]) => (v.iv.length ? [{ underlying, iv: median(v.iv)!, vol: v.vol, ratio: median(v.iv)! / v.vol }] : [])).sort((a, b) => b.ratio - a.ratio) };
}

// ---------- آپشن روی دارایی خودت ----------
export type Overlay = { name: string; legs: SLeg[]; days: number; contracts: number; cash: number; ev_diff_pct: number; worst_before: number; worst_after: number; cap_pct: Num; cush: number; pop: number; ivr: Num; est: boolean; advice: "پیشنهاد" | "ممکن"; why: string };
export function overlay(symbol: string, qty: number, all: Opt[], h: Series, rf: number, trend: number): Overlay[] {
  const g = all.filter((o) => o.underlying === symbol && o.days_left >= 10 && o.days_left <= 100 && good(o)); if (!g.length || qty < 1000) return []; const S = g[0].spot, f = FEES[g[0].etf ? "etf" : "stock"], out: Overlay[] = [];
  for (const days of new Set(g.map((o) => o.days_left))) {
    const d = dist(h, S, days, rf); if (!d) continue; const E = g.filter((o) => o.days_left === days), C = E.filter((o) => o.kind === "call" && o.strike >= S && o.strike <= 1.25 * S), P = E.filter((o) => o.kind === "put" && o.strike >= 0.85 * S && o.strike <= 1.03 * S), ua: SLeg = { side: 1, what: "ua", symbol, strike: 0, price: S }, alone = evaluate("", "خنثی", symbol, [ua], d, rf, f, null, null, false);
    const add = (name: string, L: [Opt, 1 | -1][]) => {
      const iv = median(L.map(([o]) => o.iv)), x = evaluate(name, "خنثی", symbol, [ua, ...L.map(([o, s]) => leg(o, s))], d, rf, f, cap(L), iv, g[0].uaBlocked), n = Math.min(Math.floor(qty / 1000), x.capacity ?? Infinity); if (n < 1) return; const cash = L.reduce((s, [o, sd]) => s - sd * leg(o, sd).price * (1 + sd * f.oBuy), 0) * n * 1000, k = L.find(([o, s]) => o.kind === "call" && s < 0)?.[0].strike, diff = (x.ev - alone.ev) / S, rich = (x.ivr ?? 0) > 1.1;
      const yes = name === "کاوردکال" ? diff > 0 && rich && trend < 0.5 : trend < -0.1 && (name === "کالر" ? diff > -0.01 : diff > -0.015);
      out.push({ name, cush: cash / (n * 1000) / S, legs: x.legs.slice(1), days, contracts: n, cash, ev_diff_pct: diff, worst_before: alone.worst / S, worst_after: x.worst / S, cap_pct: k ? (k * (1 - f.ex - f.tax) + cash / (n * 1000)) / S - 1 : null, pop: x.pop, ivr: x.ivr, est: x.est, advice: yes ? "پیشنهاد" : "ممکن",
        why: name === "کاوردکال" ? (yes ? "اختیارها گران‌تر از نوسان واقعی‌اند و روند تند صعودی نیست" : trend >= 0.5 ? "روند تند صعودی است؛ سقف گذاشتن روی سود به‌صرفه نیست" : "اختیارها گران نیستند؛ پولی که می‌گیری جبران سقف سود را نمی‌کند") : yes ? "روند ضعیف است و هزینه بیمه کم" : trend >= -0.1 ? "روند ضعیف نیست؛ بیمه الان ضروری نیست" : "بیمه گران است" });
    };
    for (const c of C) add("کاوردکال", [[c, -1]]); for (const p of P) { add("پوت محافظ", [[p, 1]]); for (const c of C) if (c.strike > S * 1.03) add("کالر", [[p, 1], [c, -1]]); }
  }
  const best = (n: string, key: (o: Overlay) => number) => out.filter((o) => o.name === n).sort((a, b) => Number(b.advice === "پیشنهاد") - Number(a.advice === "پیشنهاد") || key(b) - key(a)).slice(0, 2);
  return [...best("کاوردکال", (o) => o.ev_diff_pct), ...best("کالر", (o) => o.ev_diff_pct + 0.3 * (o.worst_after - o.worst_before)), ...best("پوت محافظ", (o) => o.ev_diff_pct + 0.3 * (o.worst_after - o.worst_before))].sort((a, b) => Number(b.advice === "پیشنهاد") - Number(a.advice === "پیشنهاد"));
}
