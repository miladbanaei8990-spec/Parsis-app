// پول‌یاب: با سرمایه‌ی داده‌شده، همه‌ی ترکیب‌های معقول هر زنجیره را می‌سازد، ارزیابی می‌کند و رتبه می‌دهد.
// قیمت اجرا: خرید به بهترین فروش (ask)، فروش به بهترین خرید (bid)، سهم به آخرین قیمت.
import type { Chain, StrikeRow } from './chain';
import { atmVol } from './chain';
import { buildLegs, evaluate, templateByKey, type Evaluation, type FeeSchedule, type Leg, type Role, type View } from './strategy';
import type { OptionQuote } from './types';

export interface FinderSettings {
  capitalRial: number;
  /** حداکثر ضرر مجاز از کل سرمایه، درصد (۰ = بدون محدودیت) */
  maxLossPctOfCapital: number;
  fees: FeeSchedule;
  rate: number;
  drift: number;
  fallbackVol: number;
  strategies: string[];
  views: View[] | null;
  maxDays: number;
  minDays: number;
  minProbability: number;
  underlyings: string[] | null;
  /** افق «سود چند روز آینده» */
  horizonDays?: number;
}

export interface Candidate {
  id: string;
  chain: Chain;
  templateKey: string;
  strikes: Partial<Record<Role, number>>;
  quotes: (OptionQuote | null)[];
  prices: number[];
  legs: Leg[];
  eval: Evaluation;
  vol: number;
  volIsFallback: boolean;
  /** هر واحد = یک قرارداد از هر پایه (به‌ازای contractSize سهم) */
  unitCapitalRial: number;
  units: number;
  totalCapitalRial: number;
  totalMaxProfitRial: number | null;
  totalMaxLossRial: number | null;
  totalExpectedRial: number | null;
  totalHorizonRial: number | null;
  totalUnchangedRial: number;
  limitedBy: 'capital' | 'risk';
}


function nearestIndex(rows: StrikeRow[], spot: number): number {
  let best = 0;
  rows.forEach((r, i) => { if (Math.abs(r.strike - spot) < Math.abs(rows[best].strike - spot)) best = i; });
  return best;
}

interface Combo { key: string; strikes: Partial<Record<Role, number>>; quotes: (OptionQuote | null)[] }

function combos(c: Chain, wanted: Set<string>): Combo[] {
  const rows = c.rows;
  const spot = c.spot!;
  const out: Combo[] = [];
  const add = (key: string, strikes: Partial<Record<Role, number>>, quotes: (OptionQuote | null | undefined)[]) => {
    if (!wanted.has(key) || quotes.some((q) => q === undefined)) return;
    out.push({ key, strikes, quotes: quotes as (OptionQuote | null)[] });
  };
  const below = rows.map((r, i) => ({ r, i })).filter((x) => x.r.strike <= spot).slice(-3);
  const above = rows.map((r, i) => ({ r, i })).filter((x) => x.r.strike >= spot).slice(0, 3);
  const atm = nearestIndex(rows, spot);

  rows.forEach((r, i) => {
    add('long_call', { K1: r.strike }, [r.call]);
    add('long_put', { K1: r.strike }, [r.put]);
    add('covered_call', { K1: r.strike }, [null, r.call]);
    add('married_put', { K1: r.strike }, [null, r.put]);
    add('conversion', { K1: r.strike }, [null, r.put, r.call]);
    for (let j = i + 1; j < rows.length && j <= i + 3; j++) {
      const s = { K1: r.strike, K2: rows[j].strike };
      add('bull_call_spread', s, [r.call, rows[j].call]);
      add('bear_put_spread', s, [r.put, rows[j].put]);
      add('bull_put_spread', s, [r.put, rows[j].put]);
      add('bear_call_spread', s, [r.call, rows[j].call]);
    }
    for (const step of [1, 2]) {
      const j = i + step;
      const k = i + 2 * step;
      if (k < rows.length && Math.abs(rows[j].strike - r.strike - (rows[k].strike - rows[j].strike)) < 1e-9) {
        const s = { K1: r.strike, K2: rows[j].strike, K3: rows[k].strike };
        add('long_call_butterfly', s, [r.call, rows[j].call, rows[k].call]);
        add('long_put_butterfly', s, [r.put, rows[j].put, rows[k].put]);
      }
    }
  });
  for (const lo of below) for (const hi of above) {
    if (lo.r.strike < hi.r.strike) {
      add('collar', { K1: lo.r.strike, K2: hi.r.strike }, [null, lo.r.put, hi.r.call]);
      add('long_strangle', { K1: lo.r.strike, K2: hi.r.strike }, [lo.r.put, hi.r.call]);
    }
    for (const w1 of [1, 2]) for (const w2 of [1, 2]) {
      const a = rows[lo.i - w1];
      const d = rows[hi.i + w2];
      if (a && d && lo.r.strike < hi.r.strike) {
        add('iron_condor', { K1: a.strike, K2: lo.r.strike, K3: hi.r.strike, K4: d.strike }, [a.put, lo.r.put, hi.r.call, d.call]);
      }
    }
  }
  for (const i of [atm - 1, atm, atm + 1]) if (rows[i]) add('long_straddle', { K1: rows[i].strike }, [rows[i].call, rows[i].put]);
  return out;
}


export function findCandidates(chains: Chain[], s: FinderSettings): Candidate[] {
  const wanted = new Set(s.strategies);
  const out: Candidate[] = [];
  for (const c of chains) {
    if (!c.spot || c.daysLeft < s.minDays || c.daysLeft > s.maxDays || c.daysLeft < 1) continue;
    if (s.underlyings && !s.underlyings.includes(c.underlying)) continue;
    const iv = atmVol(c, s.rate);
    const vol = iv ?? s.fallbackVol;
    for (const combo of combos(c, wanted)) {
      const t = templateByKey(combo.key)!;
      if (s.views && !s.views.includes(t.view)) continue;
      const prices: number[] = [];
      let ok = true;
      t.legs.forEach(([kind, side], i) => {
        if (kind === 'stock') { prices.push(c.spot!); return; }
        const q = combo.quotes[i];
        const p = side > 0 ? q?.ask : q?.bid;
        if (!p) ok = false;
        prices.push(p ?? 0);
      });
      if (!ok) continue;
      let legs: Leg[];
      try { legs = buildLegs(t, combo.strikes, prices); } catch { continue; }
      const ev = evaluate(legs, { spot: c.spot, daysToExpiry: c.daysLeft, volatility: vol, rate: s.rate, drift: s.drift }, s.fees, { light: true, integrationPoints: 400, horizonDays: s.horizonDays ?? 3 });
      if (ev.capital == null || ev.capital <= 0) continue;
      if ((ev.probabilityProfit ?? 0) * 100 < s.minProbability) continue;
      const unitCapitalRial = ev.capital * c.contractSize;
      let units = Math.floor(s.capitalRial / unitCapitalRial);
      let limitedBy: Candidate['limitedBy'] = 'capital';
      if (s.maxLossPctOfCapital > 0 && ev.maxLoss != null && ev.maxLoss > 0) {
        const byRisk = Math.floor((s.capitalRial * s.maxLossPctOfCapital) / 100 / (ev.maxLoss * c.contractSize));
        if (byRisk < units) { units = byRisk; limitedBy = 'risk'; }
      }
      if (s.maxLossPctOfCapital > 0 && ev.maxLoss == null) continue;
      if (units < 1) continue;
      const k = c.contractSize * units;
      out.push({
        id: `${c.id}|${combo.key}|${Object.values(combo.strikes).join('-')}`,
        chain: c, templateKey: combo.key, strikes: combo.strikes, quotes: combo.quotes, prices, legs, eval: ev, vol, volIsFallback: iv == null,
        unitCapitalRial, units, totalCapitalRial: unitCapitalRial * units,
        totalMaxProfitRial: ev.maxProfit == null ? null : ev.maxProfit * k,
        totalMaxLossRial: ev.maxLoss == null ? null : ev.maxLoss * k,
        totalExpectedRial: ev.expectedPnl == null ? null : ev.expectedPnl * k,
        totalHorizonRial: ev.horizonPnl == null ? null : ev.horizonPnl * k,
        totalUnchangedRial: ev.unchangedPnl * k,
        limitedBy,
      });
    }
  }
  return out;
}

export type SortKey = 'horizon' | 'monthly' | 'safety' | 'expected' | 'probability' | 'annualized' | 'locked';

export function sortValue(c: Candidate, key: SortKey): number {
  const e = c.eval;
  const fin = (x: number | null) => (x == null || Number.isNaN(x) ? -Infinity : x);
  switch (key) {
    // سود ریالی کل موقعیت با سرمایه‌ی شما، اگر بعد از چند روز ببندید و قیمت ثابت بماند
    case 'horizon': return fin(c.totalHorizonRial);
    case 'monthly': return fin(e.monthlyPct);
    case 'safety': return e.safetyDownPct == null ? -1000 + fin(e.needMovePct == null ? null : -Math.abs(e.needMovePct)) : Math.min(e.safetyDownPct, 1000) + (e.monthlyPct ?? 0) / 1e4;
    case 'expected': return fin(e.expectedPct);
    case 'probability': return (e.probabilityProfit ?? 0) * 1000 + (e.expectedPct ?? 0) / 1000;
    case 'annualized': return fin(e.annualizedPct);
    case 'locked': return e.lockedProfit != null && e.lockedProfit > 0 ? e.annualizedPct ?? 0 : -Infinity;
  }
}

export function sortCandidates(list: Candidate[], key: SortKey): Candidate[] {
  return [...list].sort((a, b) => sortValue(b, key) - sortValue(a, key));
}
