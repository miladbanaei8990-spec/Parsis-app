import { describe, it, expect } from 'vitest';
import { erf, erfc, normCdf, invNormCdf } from '../../src/engine/quanta/math';
describe('math', () => {
  it('erf/erfc known values', () => {
    expect(erf(0.3)).toBeCloseTo(0.3286267594591112, 13);
    expect(erf(1)).toBeCloseTo(0.8427007929497149, 13);
    expect(erf(-2.5)).toBeCloseTo(-0.999593047982555, 13);
    expect(erfc(2) / 0.004677734981047266).toBeCloseTo(1, 12);
    expect(erfc(5) / 1.5374597944280349e-12).toBeCloseTo(1, 10);
    expect(normCdf(1.96)).toBeCloseTo(0.9750021048517795, 13);
  });
  it('invNormCdf inverts normCdf', () => {
    for (const p of [0.001, 0.02, 0.3, 0.5, 0.9, 0.999]) expect(normCdf(invNormCdf(p))).toBeCloseTo(p, 8);
  });
});
