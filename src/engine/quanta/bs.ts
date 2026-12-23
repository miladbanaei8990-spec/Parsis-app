// بلک-شولز اروپایی (اختیارهای بورس تهران فقط در سررسید اعمال می‌شوند).
import { normCdf, normPdf } from './math';

export type OptKind = 'call' | 'put';

export interface Greeks {
  price: number;
  delta: number;
  gamma: number;
  /** به‌ازای یک روز */
  theta: number;
  /** به‌ازای ۱٪ نوسان */
  vega: number;
  /** به‌ازای ۱٪ نرخ بهره */
  rho: number;
}

/** t به سال، rate و vol اعشاری سالانه. */
export function bs(kind: OptKind, s: number, k: number, t: number, rate: number, vol: number): Greeks {
  if (t <= 0 || vol <= 0) {
    const intrinsic = kind === 'call' ? Math.max(s - k, 0) : Math.max(k - s, 0);
    const itm = kind === 'call' ? s > k : s < k;
    return { price: intrinsic, delta: itm ? (kind === 'call' ? 1 : -1) : 0, gamma: 0, theta: 0, vega: 0, rho: 0 };
  }
  const sq = Math.sqrt(t);
  const d1 = (Math.log(s / k) + (rate + 0.5 * vol * vol) * t) / (vol * sq);
  const d2 = d1 - vol * sq;
  const disc = Math.exp(-rate * t);
  const pdf = normPdf(d1);
  const gamma = pdf / (s * vol * sq);
  const vega = (s * pdf * sq) / 100;
  if (kind === 'call') {
    const nd1 = normCdf(d1);
    const nd2 = normCdf(d2);
    return {
      price: s * nd1 - k * disc * nd2,
      delta: nd1,
      gamma,
      theta: (-(s * pdf * vol) / (2 * sq) - rate * k * disc * nd2) / 365,
      vega,
      rho: (k * t * disc * nd2) / 100,
    };
  }
  const n1 = normCdf(-d1);
  const n2 = normCdf(-d2);
  return {
    price: k * disc * n2 - s * n1,
    delta: -n1,
    gamma,
    theta: (-(s * pdf * vol) / (2 * sq) + rate * k * disc * n2) / 365,
    vega,
    rho: (-k * t * disc * n2) / 100,
  };
}

/** نوسان ضمنی با دوبخشی (پایدار برای قیمت‌های دور از پول). null اگر قیمت خارج از محدوده‌ی بی‌آربیتراژ باشد. */
export function impliedVol(kind: OptKind, price: number, s: number, k: number, t: number, rate: number): number | null {
  if (!(price > 0) || !(s > 0) || !(k > 0) || t <= 0) return null;
  const disc = Math.exp(-rate * t);
  const lower = kind === 'call' ? Math.max(s - k * disc, 0) : Math.max(k * disc - s, 0);
  const upper = kind === 'call' ? s : k * disc;
  if (price <= lower + 1e-9 || price >= upper) return null;
  let lo = 1e-4;
  let hi = 5;
  if (bs(kind, s, k, t, rate, hi).price < price) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (bs(kind, s, k, t, rate, mid).price > price) hi = mid;
    else lo = mid;
    if (hi - lo < 1e-6) break;
  }
  return (lo + hi) / 2;
}
