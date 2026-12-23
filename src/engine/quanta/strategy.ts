// موتور عمومی استراتژی‌های آپشن - برگردان موتور پایتون کوانتاکور (parsis/engine/strategies).
// همه‌ی مبالغ «به‌ازای یک سهم» از هر واحد استراتژی‌اند؛ ضرب در اندازه‌ی قرارداد با مصرف‌کننده است.
// ساده‌سازی‌ها: اعمال فقط در سررسید؛ هر اختیار در سود در سررسید اعمال فرض می‌شود؛
// احتمال‌ها از مدل لگ‌نرمال‌اند (تخمین مدل، نه پیش‌بینی).
import { bs } from './bs';
import { invNormCdf, normCdf } from './math';

export type LegKind = 'stock' | 'call' | 'put';

export interface Leg {
  kind: LegKind;
  side: 1 | -1;
  price: number;
  strike?: number;
  qty: number;
}

export interface FeeSchedule {
  optionBuy: number;
  optionSell: number;
  stockBuy: number;
  stockSell: number;
  /** کارمزد اعمال، هر دو طرف، روی ارزش به قیمت اعمال */
  exercise: number;
  /** مالیات نقل و انتقال، فقط طرف واگذارکننده در تسویه‌ی فیزیکی */
  transferTax: number;
  settlement: 'physical' | 'cash';
}

export const ZERO_FEES: FeeSchedule = {
  optionBuy: 0, optionSell: 0, stockBuy: 0, stockSell: 0, exercise: 0, transferTax: 0, settlement: 'physical',
};

export type FeePresetKey = 'tse_stock' | 'tse_etf' | 'ime';

/** نرخ‌های رسمی قرارداد اختیار؛ کارمزد خرید/فروش خود سهم جدا (در تنظیمات) وارد می‌شود. */
export const FEE_PRESETS: Record<FeePresetKey, Pick<FeeSchedule, 'optionBuy' | 'optionSell' | 'exercise' | 'transferTax'>> = {
  tse_stock: { optionBuy: 0.001, optionSell: 0.001, exercise: 0.0005, transferTax: 0.005 },
  tse_etf: { optionBuy: 0.001, optionSell: 0.001, exercise: 0.0005, transferTax: 0 },
  ime: { optionBuy: 0.0012, optionSell: 0.0012, exercise: 0.0014, transferTax: 0 },
};

export interface MarketInputs {
  spot: number;
  daysToExpiry: number;
  volatility?: number | null;
  rate?: number;
  drift?: number;
}

export type View = 'very_bullish' | 'bullish' | 'neutral' | 'bearish' | 'very_bearish' | 'volatile';
export type Role = 'K1' | 'K2' | 'K3' | 'K4';

export interface StrategyTemplate {
  key: string;
  nameFa: string;
  nameEn: string;
  view: View;
  legs: [LegKind, 1 | -1, number, Role | null][];
  noteFa?: string;
  /** فروش پوشش‌داده‌نشده دارد (وجه تضمین لازم است) */
  naked?: boolean;
}

export const CATALOG: StrategyTemplate[] = [
  { key: 'long_call', nameFa: 'خرید اختیار خرید', nameEn: 'Long Call', view: 'very_bullish', legs: [['call', 1, 1, 'K1']] },
  { key: 'short_call', nameFa: 'فروش اختیار خرید', nameEn: 'Naked Call', view: 'bearish', legs: [['call', -1, 1, 'K1']], noteFa: 'ضرر بالقوه نامحدود؛ نیازمند وجه تضمین', naked: true },
  { key: 'long_put', nameFa: 'خرید اختیار فروش', nameEn: 'Long Put', view: 'very_bearish', legs: [['put', 1, 1, 'K1']] },
  { key: 'short_put', nameFa: 'فروش اختیار فروش', nameEn: 'Naked Put', view: 'bullish', legs: [['put', -1, 1, 'K1']], noteFa: 'نیازمند وجه تضمین', naked: true },
  { key: 'covered_call', nameFa: 'کاوردکال', nameEn: 'Covered Call', view: 'bullish', legs: [['stock', 1, 1, null], ['call', -1, 1, 'K1']] },
  { key: 'married_put', nameFa: 'مرید پوت', nameEn: 'Married Put', view: 'very_bullish', legs: [['stock', 1, 1, null], ['put', 1, 1, 'K1']] },
  { key: 'collar', nameFa: 'کولار', nameEn: 'Collar', view: 'bullish', legs: [['stock', 1, 1, null], ['put', 1, 1, 'K1'], ['call', -1, 1, 'K2']] },
  { key: 'bull_call_spread', nameFa: 'کال اسپرد صعودی', nameEn: 'Bull Call Spread', view: 'bullish', legs: [['call', 1, 1, 'K1'], ['call', -1, 1, 'K2']] },
  { key: 'bear_put_spread', nameFa: 'پوت اسپرد نزولی', nameEn: 'Bear Put Spread', view: 'bearish', legs: [['put', -1, 1, 'K1'], ['put', 1, 1, 'K2']] },
  { key: 'bull_put_spread', nameFa: 'پوت اسپرد صعودی (اعتباری)', nameEn: 'Bull Put Spread', view: 'bullish', legs: [['put', 1, 1, 'K1'], ['put', -1, 1, 'K2']] },
  { key: 'bear_call_spread', nameFa: 'کال اسپرد نزولی (اعتباری)', nameEn: 'Bear Call Spread', view: 'bearish', legs: [['call', -1, 1, 'K1'], ['call', 1, 1, 'K2']] },
  { key: 'long_call_butterfly', nameFa: 'پروانه خرید کال', nameEn: 'Long Call Butterfly', view: 'neutral', legs: [['call', 1, 1, 'K1'], ['call', -1, 2, 'K2'], ['call', 1, 1, 'K3']] },
  { key: 'long_put_butterfly', nameFa: 'پروانه خرید پوت', nameEn: 'Long Put Butterfly', view: 'neutral', legs: [['put', 1, 1, 'K1'], ['put', -1, 2, 'K2'], ['put', 1, 1, 'K3']] },
  { key: 'iron_condor', nameFa: 'آیرون کاندور', nameEn: 'Iron Condor', view: 'neutral', legs: [['put', 1, 1, 'K1'], ['put', -1, 1, 'K2'], ['call', -1, 1, 'K3'], ['call', 1, 1, 'K4']], noteFa: 'سود ثابت اگر سهم بین K2 و K3 بماند' },
  { key: 'long_straddle', nameFa: 'استرادل خرید', nameEn: 'Long Straddle', view: 'volatile', legs: [['call', 1, 1, 'K1'], ['put', 1, 1, 'K1']], noteFa: 'سود از حرکت بزرگ در هر جهت' },
  { key: 'long_strangle', nameFa: 'استرانگل خرید', nameEn: 'Long Strangle', view: 'volatile', legs: [['put', 1, 1, 'K1'], ['call', 1, 1, 'K2']] },
  { key: 'short_straddle', nameFa: 'استرادل فروش', nameEn: 'Short Straddle', view: 'neutral', legs: [['call', -1, 1, 'K1'], ['put', -1, 1, 'K1']], noteFa: 'ضرر بالقوه نامحدود؛ نیازمند وجه تضمین', naked: true },
  { key: 'conversion', nameFa: 'کانورژن', nameEn: 'Conversion', view: 'neutral', legs: [['stock', 1, 1, null], ['put', 1, 1, 'K1'], ['call', -1, 1, 'K1']], noteFa: 'سود ثابت از ابتدا معلوم؛ حساس به کارمزد' },
];

export const templateByKey = (key: string) => CATALOG.find((t) => t.key === key);

export function rolesOf(t: StrategyTemplate): Role[] {
  return [...new Set(t.legs.map((l) => l[3]).filter((r): r is Role => !!r))].sort();
}

export function buildLegs(t: StrategyTemplate, strikes: Partial<Record<Role, number>>, prices: number[], units = 1): Leg[] {
  if (prices.length !== t.legs.length) throw new Error(`${t.nameFa}: ${t.legs.length} قیمت لازم است`);
  const roles = rolesOf(t);
  const vals = roles.map((r) => strikes[r]);
  if (vals.some((v) => !(v! > 0))) throw new Error('قیمت اعمال ناقص است');
  for (let i = 1; i < vals.length; i++) if (vals[i]! <= vals[i - 1]!) throw new Error(`قیمت‌های اعمال باید صعودی باشند (${roles.join(' < ')})`);
  return t.legs.map(([kind, side, qty, role], i) => ({ kind, side, qty: qty * units, strike: role ? strikes[role] : undefined, price: prices[i] }));
}

// --- سود و زیان سررسید ---------------------------------------------------------------

function entryCost(legs: Leg[], fees: FeeSchedule): [number, number] {
  let outlay = 0;
  let fee = 0;
  for (const leg of legs) {
    outlay += leg.side * leg.qty * leg.price;
    const rate = leg.kind === 'stock' ? (leg.side > 0 ? fees.stockBuy : fees.stockSell) : leg.side > 0 ? fees.optionBuy : fees.optionSell;
    fee += rate * leg.qty * leg.price;
  }
  return [outlay, fee];
}

function intrinsic(leg: Leg, s: number): number {
  if (leg.kind === 'stock') return s;
  if (leg.kind === 'call') return Math.max(s - leg.strike!, 0);
  return Math.max(leg.strike! - s, 0);
}

export function payoffAtExpiry(legs: Leg[], s: number, fees: FeeSchedule = ZERO_FEES): number {
  const [outlay, entryFee] = entryCost(legs, fees);
  const physical = fees.settlement === 'physical';
  let value = 0;
  let shares = 0;
  let exerciseFee = 0;
  for (const leg of legs) {
    const iv = intrinsic(leg, s);
    value += leg.side * leg.qty * iv;
    if (leg.kind === 'stock') {
      shares += leg.side * leg.qty;
    } else if (iv > 0) {
      // +1: سهم تحویل می‌گیرد (کال خریده، پوت فروخته)؛ -1: واگذار می‌کند
      const receives = leg.side * (leg.kind === 'call' ? 1 : -1);
      const rate = fees.exercise + (physical && receives < 0 ? fees.transferTax : 0);
      exerciseFee += rate * leg.qty * leg.strike!;
      if (physical) shares += receives * leg.qty;
    }
  }
  const closeFee = (shares > 0 ? fees.stockSell : fees.stockBuy) * Math.abs(shares) * s;
  return value - outlay - entryFee - exerciseFee - closeFee;
}

interface Segment { lo: number; hi: number; slope: number; intercept: number }
const at = (seg: Segment, s: number) => seg.slope * s + seg.intercept;

function segmentsOf(legs: Leg[], fees: FeeSchedule, upper: number): Segment[] {
  const pts = [...new Set([0, upper, ...legs.filter((l) => l.strike != null).map((l) => l.strike!)])].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const lo = pts[i];
    const hi = pts[i + 1];
    const a = lo + (hi - lo) / 3;
    const b = lo + (2 * (hi - lo)) / 3;
    const fa = payoffAtExpiry(legs, a, fees);
    const fb = payoffAtExpiry(legs, b, fees);
    const slope = (fb - fa) / (b - a);
    out.push({ lo, hi, slope, intercept: fa - slope * a });
  }
  return out;
}

function positiveIntervals(segs: Segment[], threshold: number, tol: number): [number, number][] {
  const out: [number, number][] = [];
  for (const seg of segs) {
    const left = at(seg, seg.lo);
    const right = at(seg, seg.hi);
    let iv: [number, number];
    if (left > threshold - tol && right > threshold - tol) iv = [seg.lo, seg.hi];
    else if (left > threshold - tol || right > threshold - tol) {
      const cross = (threshold - seg.intercept) / seg.slope;
      iv = left > threshold - tol ? [seg.lo, cross] : [cross, seg.hi];
    } else continue;
    if (out.length && Math.abs(out[out.length - 1][1] - iv[0]) <= tol * 10) out[out.length - 1][1] = iv[1];
    else out.push(iv);
  }
  return out;
}

function breakevensOf(segs: Segment[], tol: number): number[] {
  const found: number[] = [];
  segs.forEach((seg, i) => {
    const left = at(seg, seg.lo);
    const right = at(seg, seg.hi);
    if (Math.abs(seg.slope) > tol && ((left < -tol && right > tol) || (right < -tol && left > tol))) found.push(-seg.intercept / seg.slope);
    if (i + 1 < segs.length) {
      const nxt = at(segs[i + 1], seg.hi);
      if ((right < -tol && nxt > tol) || (right > tol && nxt < -tol)) found.push(seg.hi);
    }
  });
  return found.map((x) => Math.round(x * 1e6) / 1e6).sort((a, b) => a - b);
}

// --- مدل احتمال ----------------------------------------------------------------------

function lognormalCdf(x: number, m: Required<MarketInputs>): number {
  if (x <= 0) return 0;
  const t = m.daysToExpiry / 365;
  const sig = m.volatility!;
  const mean = Math.log(m.spot) + (m.drift - 0.5 * sig * sig) * t;
  return normCdf((Math.log(x) - mean) / (sig * Math.sqrt(t)));
}

function probability(intervals: [number, number][], m: Required<MarketInputs>, upper: number): number {
  let total = 0;
  for (const [lo, hi] of intervals) total += (hi >= upper ? 1 : lognormalCdf(hi, m)) - lognormalCdf(lo, m);
  return Math.min(1, Math.max(0, total));
}

const quantileCache = new Map<number, number[]>();
function zGrid(points: number): number[] {
  let g = quantileCache.get(points);
  if (!g) {
    g = Array.from({ length: points }, (_, i) => invNormCdf((i + 0.5) / points));
    quantileCache.set(points, g);
  }
  return g;
}

function expectedPayoff(legs: Leg[], fees: FeeSchedule, m: Required<MarketInputs>, points: number): number {
  const t = m.daysToExpiry / 365;
  const sig = m.volatility!;
  const mean = Math.log(m.spot) + (m.drift - 0.5 * sig * sig) * t;
  const sd = sig * Math.sqrt(t);
  let total = 0;
  for (const z of zGrid(points)) total += payoffAtExpiry(legs, Math.exp(mean + sd * z), fees);
  return total / points;
}

// --- ارزیابی کامل --------------------------------------------------------------------

export interface CurvePoint { price: number; expiry: number; today: number | null }

export interface Evaluation {
  outlay: number;
  entryFees: number;
  capital: number | null;
  marginRequired: boolean;
  capitalIsMaxLoss: boolean;
  breakevens: number[];
  maxProfit: number | null;
  maxLoss: number | null;
  lockedProfit: number | null;
  maxProfitPct: number | null;
  maxLossPct: number | null;
  annualizedPct: number | null;
  profitRegion: [number, number | null][];
  probabilityProfit: number | null;
  probabilityMaxProfit: number | null;
  expectedPnl: number | null;
  expectedPct: number | null;
  greeks: { delta: number; gamma: number; theta: number; vega: number } | null;
  sensitivity: { movePct: number; price: number; pnl: number; pnlPct: number | null }[];
  curve: CurvePoint[];
  feesIncluded: boolean;
  /** سود و زیان سررسید اگر قیمت سهم همین بماند */
  unchangedPnl: number;
  unchangedPct: number | null;
  /** همان بازده، تبدیل به یک ماه (۳۰ روز، مرکب) */
  monthlyPct: number | null;
  /** تا چند درصد ریزش/رشد سهم تا سررسید ضرر نمی‌کنید (Infinity = در هر مقدار)؛ null اگر الان در محدوده‌ی سود نیست */
  safetyDownPct: number | null;
  safetyUpPct: number | null;
  /** اگر الان در محدوده‌ی سود نیست: چند درصد حرکت لازم است تا به سربه‌سر برسد (مثبت = رشد، منفی = ریزش) */
  needMovePct: number | null;
  /** سود و زیان اگر بعد از horizonDays روز با قیمت منصفانه‌ی مدل ببندید و قیمت سهم تغییر نکند */
  horizonDays: number;
  horizonPnl: number | null;
  horizonPct: number | null;
  notes: string[];
}

export interface EvaluateOptions {
  sensitivityPcts?: number[];
  curvePoints?: number;
  /** نقاط انتگرال امید؛ برای اسکن سریع کمتر */
  integrationPoints?: number;
  /** فقط اعداد اصلی (بدون منحنی/حساسیت/یونانی) - برای پول‌یاب */
  light?: boolean;
  /** افق کوتاه‌مدت به روز (پیش‌فرض ۳) */
  horizonDays?: number;
}

function uncoveredShorts(legs: Leg[]): boolean {
  const count = (k: LegKind, side: number) => legs.filter((l) => l.kind === k && l.side === side).reduce((a, l) => a + l.qty, 0);
  return count('call', -1) > count('call', 1) + count('stock', 1) || count('put', -1) > count('put', 1);
}

export function evaluate(legs: Leg[], market: MarketInputs, fees: FeeSchedule | null = null, opts: EvaluateOptions = {}): Evaluation {
  if (!legs.length) throw new Error('حداقل یک پایه لازم است');
  if (!(market.spot > 0)) throw new Error('قیمت سهم باید مثبت باشد');
  for (const l of legs) if (l.kind !== 'stock' && !(l.strike! > 0)) throw new Error('هر اختیار قیمت اعمال مثبت لازم دارد');
  const m: Required<MarketInputs> = { rate: 0, drift: 0, volatility: null, ...market } as Required<MarketInputs>;
  const feesIncluded = fees != null;
  const f = fees ?? ZERO_FEES;
  const spot = m.spot;
  const tol = 1e-9 * spot;
  const maxStrike = Math.max(spot, ...legs.filter((l) => l.strike).map((l) => l.strike!));
  const upper = maxStrike * 10;

  const [outlay, entryFees] = entryCost(legs, f);
  const marginRequired = uncoveredShorts(legs);
  let capital: number | null = marginRequired || outlay + entryFees <= tol ? null : outlay + entryFees;
  let capitalIsMaxLoss = false;

  const segs = segmentsOf(legs, f, upper);
  const ends = segs.flatMap((s) => [at(s, s.lo), at(s, s.hi)]);
  const topSlope = segs[segs.length - 1].slope;
  const maxProfit = topSlope > tol ? null : Math.max(...ends);
  const minValue = topSlope < -tol ? null : Math.min(...ends);
  const maxLoss = minValue == null ? null : Math.max(0, -minValue);
  if (capital == null && !marginRequired && maxLoss != null && maxLoss > tol) {
    capital = maxLoss;
    capitalIsMaxLoss = true;
  }
  const lockedProfit = maxProfit != null && minValue != null && maxProfit - minValue <= tol * 10 ? maxProfit : null;
  const pct = (x: number | null) => (x == null || capital == null ? null : (100 * x) / capital);

  const maxProfitPct = pct(maxProfit);
  let annualizedPct: number | null = null;
  if (maxProfitPct != null && m.daysToExpiry >= 1 && maxProfitPct > -100) {
    const v = 100 * (Math.pow(1 + maxProfitPct / 100, 365 / m.daysToExpiry) - 1);
    annualizedPct = Number.isFinite(v) ? v : null;
  }

  const profitIntervals = positiveIntervals(segs, 0, tol);
  const notes: string[] = [];
  let probabilityProfit: number | null = null;
  let probabilityMaxProfit: number | null = null;
  let expectedPnl: number | null = null;
  let greeks: Evaluation['greeks'] = null;
  const hasModel = m.volatility != null && m.volatility > 0 && m.daysToExpiry > 0;
  if (hasModel) {
    probabilityProfit = probability(profitIntervals, m, upper);
    if (maxProfit != null && lockedProfit == null) probabilityMaxProfit = probability(positiveIntervals(segs, maxProfit, tol * 10), m, upper);
    expectedPnl = expectedPayoff(legs, f, m, opts.integrationPoints ?? 4000);
    if (!opts.light) {
      greeks = { delta: 0, gamma: 0, theta: 0, vega: 0 };
      for (const l of legs) {
        if (l.kind === 'stock') { greeks.delta += l.side * l.qty; continue; }
        const g = bs(l.kind, spot, l.strike!, m.daysToExpiry / 365, m.rate, m.volatility!);
        greeks.delta += l.side * l.qty * g.delta;
        greeks.gamma += l.side * l.qty * g.gamma;
        greeks.theta += l.side * l.qty * g.theta;
        greeks.vega += l.side * l.qty * g.vega;
      }
    }
  } else notes.push('احتمال‌ها، امید، یونانی‌ها و منحنی امروز به نوسان و روز مانده‌ی مثبت نیاز دارند');
  if (capitalIsMaxLoss) notes.push('دریافت خالص: سرمایه = حداکثر ضرر (وجه تضمین واقعی کارگزاری ممکن است بیشتر باشد)');
  if (marginRequired) notes.push('فروش اختیار پوشش‌داده‌نشده: سرمایه به وجه تضمین کارگزاری بستگی دارد و حساب نشده');
  if (!feesIncluded) notes.push('بدون کارمزد');
  else if (legs.some((l) => l.kind === 'stock') && f.stockBuy === 0 && f.stockSell === 0) notes.push('کارمزد خرید/فروش سهم پایه وارد نشده');

  const breakevens = breakevensOf(segs, tol);

  // اگر قیمت ثابت بماند (تا سررسید) و ماهانه‌اش
  const unchangedPnl = payoffAtExpiry(legs, spot, f);
  const unchangedPct = pct(unchangedPnl);
  let monthlyPct: number | null = null;
  if (unchangedPct != null && m.daysToExpiry >= 1 && unchangedPct > -100) {
    const v = 100 * (Math.pow(1 + unchangedPct / 100, 30 / m.daysToExpiry) - 1);
    monthlyPct = Number.isFinite(v) ? v : null;
  }
  // حاشیه‌ی امن: بازه‌ی سودی که قیمت فعلی داخل آن است
  let safetyDownPct: number | null = null;
  let safetyUpPct: number | null = null;
  let needMovePct: number | null = null;
  const inside = profitIntervals.find(([lo, hi]) => lo <= spot && spot <= hi);
  if (inside) {
    safetyDownPct = inside[0] <= tol ? Infinity : (100 * (spot - inside[0])) / spot;
    safetyUpPct = inside[1] >= upper ? Infinity : (100 * (inside[1] - spot)) / spot;
  } else if (profitIntervals.length) {
    let best: number | null = null;
    for (const [lo, hi] of profitIntervals) {
      const target = lo > spot ? lo : hi;
      const move = (100 * (target - spot)) / spot;
      if (best == null || Math.abs(move) < Math.abs(best)) best = move;
    }
    needMovePct = best;
  }
  // کوتاه‌مدت: بستن بعد از چند روز با قیمت ثابت سهم، به قیمت منصفانه‌ی مدل
  const horizonDays = opts.horizonDays ?? 3;
  let horizonPnl: number | null = null;
  if (hasModel) {
    const left = m.daysToExpiry - horizonDays;
    if (left <= 0) horizonPnl = unchangedPnl;
    else {
      let v = 0;
      for (const l of legs) v += l.side * l.qty * (l.kind === 'stock' ? spot : bs(l.kind, spot, l.strike!, left / 365, m.rate, m.volatility!).price);
      horizonPnl = v - outlay - entryFees;
    }
  }
  const sensitivity: Evaluation['sensitivity'] = [];
  const curve: CurvePoint[] = [];
  if (!opts.light) {
    for (const move of opts.sensitivityPcts ?? [-30, -20, -10, -5, 0, 5, 10, 20, 30]) {
      const s = spot * (1 + move / 100);
      const pnl = payoffAtExpiry(legs, s, f);
      sensitivity.push({ movePct: move, price: s, pnl, pnlPct: pct(pnl) });
    }
    const n = opts.curvePoints ?? 81;
    const lo = spot * 0.5;
    const hi = spot * 1.5;
    const grid = new Set<number>();
    for (let i = 0; i < n; i++) grid.add(lo + ((hi - lo) * i) / (n - 1));
    for (const x of [...legs.filter((l) => l.strike).map((l) => l.strike!), ...breakevens]) if (x > lo && x < hi) grid.add(x);
    const t = m.daysToExpiry / 365;
    for (const s of [...grid].sort((a, b) => a - b)) {
      let today: number | null = null;
      if (hasModel) {
        let v = 0;
        for (const l of legs) v += l.side * l.qty * (l.kind === 'stock' ? s : bs(l.kind, s, l.strike!, t, m.rate, m.volatility!).price);
        today = v - outlay - entryFees;
      }
      curve.push({ price: s, expiry: payoffAtExpiry(legs, s, f), today });
    }
  }

  return {
    outlay, entryFees, capital, marginRequired, capitalIsMaxLoss, breakevens, maxProfit, maxLoss, lockedProfit,
    maxProfitPct, maxLossPct: pct(maxLoss), annualizedPct,
    profitRegion: profitIntervals.map(([lo, hi]) => [Math.round(lo * 1e6) / 1e6, hi >= upper ? null : Math.round(hi * 1e6) / 1e6]),
    probabilityProfit, probabilityMaxProfit, expectedPnl, expectedPct: pct(expectedPnl), greeks, sensitivity, curve, feesIncluded, notes,
    unchangedPnl, unchangedPct, monthlyPct, safetyDownPct, safetyUpPct, needMovePct, horizonDays, horizonPnl, horizonPct: pct(horizonPnl),
  };
}
