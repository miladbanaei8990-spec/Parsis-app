// گروه‌بندی قراردادها به زنجیره (پایه + سررسید) و محاسبه‌ی نوسان ضمنی.
import type { OptionQuote, Snapshot } from './types';
import { bs, impliedVol, type Greeks } from './bs';
import { median } from './math';

export interface StrikeRow { strike: number; call?: OptionQuote; put?: OptionQuote }

export interface Chain {
  id: string;
  underlying: string;
  expiry: string;
  daysLeft: number;
  spot: number | null;
  contractSize: number;
  rows: StrikeRow[];
  volume: number;
}

export function groupChains(snap: Snapshot | null): Chain[] {
  if (!snap) return [];
  const map = new Map<string, Chain>();
  for (const o of snap.options) {
    const id = `${o.underlying}|${o.expiry}`;
    let c = map.get(id);
    if (!c) {
      c = { id, underlying: o.underlying, expiry: o.expiry, daysLeft: o.daysLeft, spot: snap.underlyings[o.underlying]?.last ?? null, contractSize: o.contractSize, rows: [], volume: 0 };
      map.set(id, c);
    }
    let row = c.rows.find((r) => r.strike === o.strike);
    if (!row) { row = { strike: o.strike }; c.rows.push(row); }
    row[o.kind] = o;
    c.volume += o.volume;
  }
  const out = [...map.values()];
  for (const c of out) c.rows.sort((a, b) => a.strike - b.strike);
  return out.sort((a, b) => a.underlying.localeCompare(b.underlying, 'fa') || a.expiry.localeCompare(b.expiry));
}

/** قیمت مرجع: میانه‌ی بهترین خرید و فروش، وگرنه آخرین معامله، وگرنه پایانی */
export function refPrice(o: OptionQuote): number | null {
  if (o.bid && o.ask && o.ask >= o.bid) return (o.bid + o.ask) / 2;
  return o.last ?? o.close ?? null;
}

export function optionIv(o: OptionQuote, spot: number | null, rate: number): number | null {
  const p = refPrice(o);
  if (!spot || !p || o.daysLeft <= 0) return null;
  return impliedVol(o.kind, p, spot, o.strike, o.daysLeft / 365, rate);
}

/** نوسان «در پول»: میانه‌ی نوسان ضمنی نزدیک‌ترین قیمت‌های اعمال به قیمت سهم */
export function atmVol(c: Chain, rate: number): number | null {
  if (!c.spot) return null;
  const near = [...c.rows].sort((a, b) => Math.abs(a.strike - c.spot!) - Math.abs(b.strike - c.spot!)).slice(0, 3);
  const ivs: number[] = [];
  for (const r of near) for (const o of [r.call, r.put]) if (o) { const v = optionIv(o, c.spot, rate); if (v) ivs.push(v); }
  return median(ivs);
}

export interface OptionAnalytics {
  iv: number | null;
  model: Greeks | null;
  intrinsic: number;
  timeValue: number | null;
  breakeven: number | null;
  leverage: number | null;
  moneyness: 'ITM' | 'ATM' | 'OTM';
}

export function analyze(o: OptionQuote, spot: number | null, rate: number, fallbackVol: number): OptionAnalytics {
  const p = refPrice(o);
  const intrinsic = spot ? (o.kind === 'call' ? Math.max(spot - o.strike, 0) : Math.max(o.strike - spot, 0)) : 0;
  const iv = optionIv(o, spot, rate);
  const model = spot ? bs(o.kind, spot, o.strike, o.daysLeft / 365, rate, iv ?? fallbackVol) : null;
  const near = spot ? Math.abs(spot - o.strike) / spot < 0.02 : false;
  return {
    iv,
    model,
    intrinsic,
    timeValue: p != null ? p - intrinsic : null,
    breakeven: p != null ? (o.kind === 'call' ? o.strike + p : o.strike - p) : null,
    leverage: p && spot && model ? Math.abs(model.delta) * spot / p : null,
    moneyness: near ? 'ATM' : intrinsic > 0 ? 'ITM' : 'OTM',
  };
}
