import { describe, expect, it } from 'vitest';
import {
  PSI_THRESHOLDS,
  SHIFT_THRESHOLDS,
  Z_THRESHOLDS,
  classifyByPsi,
  classifyByShift,
  classifyByZScore,
  isReportable,
} from '@/domain/anomaly/classify';
import { detectApprovalRateDrift } from '@/domain/anomaly/detectors/approval-rate';
import { detectVolumeValueSpikes } from '@/domain/anomaly/detectors/volume-value';
import { detectChargebackStep } from '@/domain/anomaly/detectors/chargeback-step';
import { detectNewDeviceBurst } from '@/domain/anomaly/detectors/new-device-burst';
import type { BucketAggregate } from '@/domain/anomaly/detectors/types';

const HOUR = 3_600_000;
const START = new Date('2026-06-01T00:00:00.000Z').getTime();

function bucket(index: number, over: Partial<BucketAggregate> = {}): BucketAggregate {
  return {
    bucketStart: new Date(START + index * HOUR),
    bucketEnd: new Date(START + (index + 1) * HOUR),
    count: 20,
    valuePaise: 0n,
    failed: 1,
    captured: 19,
    disputes: 0,
    newDevices: 0,
    cities: [],
    ...over,
  };
}

const flat = (length: number, over: Partial<BucketAggregate> = {}) =>
  Array.from({ length }, (_, index) => bucket(index, over));

describe('classification thresholds', () => {
  it('maps standard scores onto the published bands', () => {
    expect(classifyByZScore(1)).toBe('NORMAL');
    expect(classifyByZScore(Z_THRESHOLDS.SUSPICIOUS)).toBe('SUSPICIOUS');
    expect(classifyByZScore(Z_THRESHOLDS.HIGH_RISK)).toBe('HIGH_RISK');
    expect(classifyByZScore(Z_THRESHOLDS.CRITICAL)).toBe('CRITICAL');
  });

  it('treats a large negative deviation by magnitude', () => {
    expect(classifyByZScore(-5)).toBe('CRITICAL');
  });

  it('maps relative shifts and stability indices', () => {
    expect(classifyByShift(SHIFT_THRESHOLDS.SUSPICIOUS)).toBe('SUSPICIOUS');
    expect(classifyByShift(SHIFT_THRESHOLDS.CRITICAL)).toBe('CRITICAL');
    expect(classifyByShift(0.2)).toBe('NORMAL');
    // 0.25 is the conventional material-shift line for PSI.
    expect(PSI_THRESHOLDS.SUSPICIOUS).toBe(0.25);
    expect(classifyByPsi(0.1)).toBe('NORMAL');
    expect(classifyByPsi(0.7)).toBe('CRITICAL');
  });

  it('reports everything except normal', () => {
    expect(isReportable('NORMAL')).toBe(false);
    expect(isReportable('SUSPICIOUS')).toBe(true);
  });
});

describe('detectVolumeValueSpikes', () => {
  it('finds nothing in a flat series', () => {
    expect(detectVolumeValueSpikes(flat(40))).toEqual([]);
  });

  it('flags a genuine spike above the recent average', () => {
    const series = flat(40).map((entry, index) => ({ ...entry, count: 20 + (index % 3) }));
    series.push(bucket(40, { count: 200 }));
    const findings = detectVolumeValueSpikes(series);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.type).toBe('VOLUME_SPIKE');
    expect(findings[0]?.observedValue).toBe(200);
  });

  it('does not report a drop as a spike', () => {
    const series = flat(40).map((entry, index) => ({ ...entry, count: 20 + (index % 3) }));
    series.push(bucket(40, { count: 0 }));
    expect(detectVolumeValueSpikes(series)).toEqual([]);
  });

  it('needs history before it will judge anything', () => {
    expect(detectVolumeValueSpikes([bucket(0, { count: 900 })])).toEqual([]);
  });
});

describe('detectApprovalRateDrift', () => {
  it('finds nothing while the failure rate holds steady', () => {
    expect(detectApprovalRateDrift(flat(60))).toEqual([]);
  });

  it('flags a sustained surge against the smoothed baseline', () => {
    const series = flat(40);
    series.push(bucket(40, { count: 25, failed: 6, captured: 19 }));
    const findings = detectApprovalRateDrift(series, { minAttempts: 15, minBaselineAttempts: 25 });
    expect(findings).toHaveLength(1);
    expect(findings[0]?.type).toBe('FAILURE_RATE_SHIFT');
    expect(findings[0]?.observedValue).toBeCloseTo(0.24, 2);
  });

  it('ignores a high rate on too few attempts to be significant', () => {
    // Two declines out of eight is a 25% failure rate and means nothing.
    const series = flat(40);
    series.push(bucket(40, { count: 8, failed: 2, captured: 6 }));
    expect(detectApprovalRateDrift(series, { minAttempts: 15 })).toEqual([]);
  });

  it('will not divide by a baseline of nothing', () => {
    // A series with no failures at all cannot say a later decline is an infinite rise.
    const series = flat(40, { failed: 0, captured: 20 });
    series.push(bucket(40, { count: 30, failed: 3, captured: 27 }));
    expect(detectApprovalRateDrift(series, { minAttempts: 15 })).toEqual([]);
  });

  it('flags the onset of a surge without re-alerting on every hour it persists', () => {
    const series = flat(40);
    for (let index = 40; index < 46; index += 1) {
      series.push(bucket(index, { count: 25, failed: 6, captured: 19 }));
    }
    const findings = detectApprovalRateDrift(series, { minAttempts: 15, minBaselineAttempts: 25 });

    // The smoothing is adaptive: the shift is reported when it happens, and once it has
    // persisted it becomes the new baseline rather than six copies of the same alert.
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.length).toBeLessThan(6);
    expect(findings[0]?.windowStart).toEqual(series[40]?.bucketStart);
  });
});

describe('detectChargebackStep', () => {
  it('needs a non-zero baseline before accumulating', () => {
    // Disputes take weeks to arrive, so the opening buckets are empty by construction.
    const series = flat(40, { disputes: 0 });
    series.push(bucket(40, { disputes: 4 }));
    expect(detectChargebackStep(series)).toEqual([]);
  });

  it('accumulates a sustained rise above an established rate', () => {
    const series = flat(30, { disputes: 1 });
    for (let index = 30; index < 40; index += 1) series.push(bucket(index, { disputes: 6 }));
    const findings = detectChargebackStep(series);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0]?.type).toBe('CHARGEBACK_STEP');
  });

  it('reports one finding per sustained run, not one per bucket', () => {
    const series = flat(30, { disputes: 1 });
    for (let index = 30; index < 60; index += 1) series.push(bucket(index, { disputes: 6 }));
    expect(detectChargebackStep(series).length).toBeLessThan(10);
  });
});

describe('detectNewDeviceBurst', () => {
  it('flags devices arriving faster than usual', () => {
    const series = flat(30).map((entry, index) => ({ ...entry, newDevices: index % 2 }));
    series.push(bucket(30, { newDevices: 20 }));
    const findings = detectNewDeviceBurst(series);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.observedValue).toBe(20);
  });

  it('ignores a handful of new devices', () => {
    const series = flat(30).map((entry, index) => ({ ...entry, newDevices: index % 2 }));
    series.push(bucket(30, { newDevices: 2 }));
    expect(detectNewDeviceBurst(series)).toEqual([]);
  });
});
