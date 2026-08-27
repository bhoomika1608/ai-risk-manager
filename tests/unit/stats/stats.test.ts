import { describe, expect, it } from 'vitest';
import {
  clamp,
  distribution,
  ewma,
  haversineKm,
  mean,
  percentile,
  populationStabilityIndex,
  rateShift,
  rollingCount,
  stdDev,
  zScore,
} from '@/domain/stats';

describe('mean and stdDev', () => {
  it('handles empty and single-value series without dividing by zero', () => {
    expect(mean([])).toBe(0);
    expect(stdDev([])).toBe(0);
    expect(stdDev([5])).toBe(0);
  });

  it('computes the sample standard deviation', () => {
    expect(mean([2, 4, 6])).toBe(4);
    expect(stdDev([2, 4, 6])).toBeCloseTo(2, 10);
  });
});

describe('zScore', () => {
  it('measures distance in standard deviations', () => {
    expect(zScore(10, 4, 2)).toBe(3);
    expect(zScore(4, 4, 2)).toBe(0);
  });

  it('returns zero when the distribution has no spread', () => {
    // A distribution with no variance cannot describe anything as unusual.
    expect(zScore(100, 4, 0)).toBe(0);
  });
});

describe('percentile', () => {
  it('interpolates between neighbouring values', () => {
    expect(percentile([1, 2, 3, 4], 0)).toBe(1);
    expect(percentile([1, 2, 3, 4], 1)).toBe(4);
    expect(percentile([1, 2, 3, 4], 0.5)).toBeCloseTo(2.5, 10);
  });

  it('is order-independent and safe on an empty series', () => {
    expect(percentile([4, 1, 3, 2], 0.5)).toBeCloseTo(2.5, 10);
    expect(percentile([], 0.9)).toBe(0);
  });
});

describe('ewma', () => {
  it('weights the newest observation by alpha', () => {
    const series = ewma([10, 20], 0.5);
    expect(series[0]).toBeCloseTo(10, 10);
    expect(series[1]).toBeCloseTo(15, 10);
  });

  it('with alpha 1 follows the series exactly', () => {
    expect(ewma([1, 9, 4], 1)).toEqual([1, 9, 4]);
  });
});

describe('rollingCount', () => {
  it('finds the busiest window, not the total', () => {
    const minute = 60_000;
    const burst = [0, minute, 2 * minute, 3 * minute, 4 * minute];
    expect(rollingCount(burst, 10 * minute)).toBe(5);
    expect(rollingCount(burst, 2 * minute)).toBe(3);
  });

  it('ignores events outside every window', () => {
    expect(rollingCount([0, 1_000_000, 2_000_000], 1_000)).toBe(1);
    expect(rollingCount([], 1_000)).toBe(0);
  });
});

describe('rateShift', () => {
  it('reports relative change against a baseline', () => {
    expect(rateShift(0.22, 0.04)).toBeCloseTo(4.5, 10);
    expect(rateShift(0.04, 0.04)).toBe(0);
  });

  it('avoids infinity when the baseline is zero', () => {
    expect(rateShift(0.1, 0)).toBe(1);
    expect(rateShift(0, 0)).toBe(0);
  });
});

describe('haversineKm', () => {
  it('measures real distances', () => {
    const mumbai = { lat: 19.076, lon: 72.8777 };
    const jakarta = { lat: -6.2088, lon: 106.8456 };
    expect(haversineKm(mumbai, jakarta)).toBeGreaterThan(4_500);
    expect(haversineKm(mumbai, jakarta)).toBeLessThan(4_800);
    expect(haversineKm(mumbai, mumbai)).toBeCloseTo(0, 6);
  });
});

describe('populationStabilityIndex', () => {
  it('is zero for identical distributions and grows as they diverge', () => {
    const base = distribution(['a', 'a', 'b', 'b']);
    expect(populationStabilityIndex(base, base)).toBeCloseTo(0, 10);

    const shifted = distribution(['a', 'a', 'a', 'a']);
    expect(populationStabilityIndex(shifted, base)).toBeGreaterThan(0.25);
  });
});

describe('clamp', () => {
  it('bounds values and treats NaN as the floor', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(Number.NaN, 0, 1)).toBe(0);
  });
});
