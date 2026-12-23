import { describe, it, expect } from 'vitest';
import ref from './reference.json';
import { buildLegs, evaluate, templateByKey, type FeeSchedule } from '../../src/engine/quanta/strategy';
import { bs, impliedVol } from '../../src/engine/quanta/bs';

const close = (a: number | null | undefined, b: number | null | undefined, rel = 1e-6) => {
  if (b == null) return expect(a).toBeNull();
  expect(a).not.toBeNull();
  expect(Math.abs((a as number) - b)).toBeLessThanOrEqual(rel * Math.max(1, Math.abs(b)));
};

describe('parity with QUANTA_CORE python engine', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const c of ref as any[]) {
    it(c.name, () => {
      const fees: FeeSchedule | null = c.fees && {
        optionBuy: c.fees.option_buy, optionSell: c.fees.option_sell, stockBuy: c.fees.stock_buy, stockSell: c.fees.stock_sell,
        exercise: c.fees.exercise, transferTax: c.fees.transfer_tax, settlement: c.fees.settlement,
      };
      const legs = buildLegs(templateByKey(c.key)!, c.strikes, c.prices);
      const e = evaluate(legs, { spot: c.market.spot, daysToExpiry: c.market.days, volatility: c.market.vol, rate: c.market.rate }, fees);
      const o = c.out;
      close(e.capital, o.capital); close(e.maxProfit, o.maxProfit); close(e.maxLoss, o.maxLoss);
      close(e.lockedProfit, o.locked); close(e.annualizedPct, o.annual);
      expect(e.marginRequired).toBe(o.margin);
      expect(e.breakevens.length).toBe(o.breakevens.length);
      e.breakevens.forEach((b, i) => close(b, o.breakevens[i]));
      close(e.probabilityProfit, o.pp, 1e-7); close(e.probabilityMaxProfit, o.pmax, 1e-7);
      close(e.expectedPnl, o.exp, 1e-5); close(e.greeks?.delta, o.delta, 1e-7); close(e.greeks?.theta, o.theta, 1e-7);
    });
  }
});

describe('black-scholes', () => {
  it('put-call parity and IV round trip', () => {
    const s = 2000, k = 2100, t = 0.2, r = 0.3, v = 0.45;
    const c = bs('call', s, k, t, r, v).price, p = bs('put', s, k, t, r, v).price;
    expect(c - p).toBeCloseTo(s - k * Math.exp(-r * t), 8);
    expect(impliedVol('call', c, s, k, t, r)!).toBeCloseTo(v, 5);
    expect(impliedVol('put', p, s, k, t, r)!).toBeCloseTo(v, 5);
    expect(impliedVol('call', 1, s, 1000, t, r)).toBeNull(); // زیر ارزش ذاتی
  });
});
