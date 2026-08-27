import { describe, expect, it } from 'vitest';
import {
  BAND_LOSS_FACTOR,
  EXPOSURE_SCORE_FLOOR,
  aggregate,
  computeConfidence,
  customerScore,
  exposurePaise,
  portfolioScore,
  rawScore,
  toBand,
  toScore,
} from '@/domain/risk-engine/score';
import type { BaselineStats, SignalResult } from '@/domain/risk-engine/types';

const signal = (ruleId: string, severity: number): SignalResult => ({
  ruleId,
  normalizedSeverity: severity,
  observedValue: 1,
  threshold: 1,
  baseline: null,
  label: ruleId,
  evidenceRefs: ['txn_000001'],
});

const weights: Record<string, number> = { A: 24, B: 22, C: 20, D: 12 };
const weightOf = (ruleId: string) => weights[ruleId] ?? 0;

const baseline: BaselineStats = {
  metric: 'transaction_amount_paise',
  mean: 100,
  stdDev: 10,
  p90: 120,
  p95: 130,
  sampleSize: 20,
  windowDays: 30,
};

describe('aggregation formula (PRD RS-1)', () => {
  it('is the published saturating curve', () => {
    // score = round(100 * (1 - exp(-raw / 42)))
    expect(toScore(0)).toBe(0);
    expect(toScore(42)).toBe(63);
    expect(toScore(1000)).toBe(100);
  });

  it('sums weight times severity', () => {
    expect(rawScore([signal('A', 1), signal('D', 0.5)], weightOf)).toBeCloseTo(30, 10);
  });

  it('clamps a severity outside [0,1] rather than trusting it', () => {
    expect(rawScore([signal('A', 5)], weightOf)).toBe(24);
    expect(rawScore([signal('A', -3)], weightOf)).toBe(0);
  });

  it('stops a pile-up of weak signals reaching Critical', () => {
    // Eight partial fires of a low-weight rule: raw 24, well inside Elevated.
    const weak = Array.from({ length: 8 }, () => signal('D', 0.25));
    expect(rawScore(weak, weightOf)).toBe(24);
    expect(toBand(toScore(rawScore(weak, weightOf)))).toBe('ELEVATED');
  });

  it('reaches Critical only once the weighted evidence is substantial', () => {
    // After rounding, the curve puts the Critical boundary just above raw 78 — the whole
    // heavy end of the rule set saturating together is what it takes.
    const four = [signal('A', 1), signal('B', 1), signal('C', 1), signal('D', 1)];
    expect(rawScore(four, weightOf)).toBe(78);
    expect(toBand(toScore(rawScore(four, weightOf)))).toBe('HIGH');

    expect(toBand(toScore(79))).toBe('CRITICAL');
  });
});

describe('band boundaries', () => {
  it('matches the published ranges exactly', () => {
    expect(toBand(0)).toBe('LOW');
    expect(toBand(29)).toBe('LOW');
    expect(toBand(30)).toBe('ELEVATED');
    expect(toBand(59)).toBe('ELEVATED');
    expect(toBand(60)).toBe('HIGH');
    expect(toBand(84)).toBe('HIGH');
    expect(toBand(85)).toBe('CRITICAL');
    expect(toBand(100)).toBe('CRITICAL');
  });
});

describe('confidence', () => {
  it('is full when nothing fired', () => {
    expect(computeConfidence({ signals: [], customerBaseline: null, historyCount: 0 })).toBe(1);
  });

  it('is lower on a portfolio fallback than on a personal baseline', () => {
    const withOwn = computeConfidence({
      signals: [signal('A', 1)],
      customerBaseline: baseline,
      historyCount: 20,
    });
    const withFallback = computeConfidence({
      signals: [signal('A', 1)],
      customerBaseline: null,
      historyCount: 20,
    });
    expect(withFallback).toBeLessThan(withOwn);
  });

  it('rises as independent signals agree', () => {
    const one = computeConfidence({
      signals: [signal('A', 1)],
      customerBaseline: baseline,
      historyCount: 20,
    });
    const three = computeConfidence({
      signals: [signal('A', 1), signal('B', 1), signal('C', 1)],
      customerBaseline: baseline,
      historyCount: 20,
    });
    expect(three).toBeGreaterThan(one);
  });

  it('is reduced by thin history', () => {
    const thin = computeConfidence({
      signals: [signal('A', 1)],
      customerBaseline: baseline,
      historyCount: 2,
    });
    const deep = computeConfidence({
      signals: [signal('A', 1)],
      customerBaseline: baseline,
      historyCount: 40,
    });
    expect(thin).toBeLessThan(deep);
  });
});

describe('aggregate', () => {
  it('orders signals by contribution so the decomposition reads top-down', () => {
    const result = aggregate({
      signals: [signal('D', 1), signal('A', 1)],
      weightOf,
      customerBaseline: baseline,
      historyCount: 10,
    });
    expect(result.signals.map((entry) => entry.ruleId)).toEqual(['A', 'D']);
  });

  it('reconciles: the stored score is the aggregate of the stored signals', () => {
    const signals = [signal('A', 0.7), signal('B', 0.4), signal('C', 1)];
    const result = aggregate({ signals, weightOf, customerBaseline: baseline, historyCount: 12 });
    expect(result.score).toBe(toScore(rawScore(result.signals, weightOf)));
    expect(result.band).toBe(toBand(result.score));
  });

  it('stamps the rule set version onto every score', () => {
    const result = aggregate({
      signals: [],
      weightOf,
      customerBaseline: null,
      historyCount: 0,
      ruleSetVersion: 'v9',
    });
    expect(result.ruleSetVersion).toBe('v9');
  });
});

describe('fraud exposure (PRD §6.1)', () => {
  const at = (
    score: number,
    band: 'LOW' | 'ELEVATED' | 'HIGH' | 'CRITICAL',
    status = 'CAPTURED',
  ) => ({
    amountPaise: 1_000_000n,
    status,
    score,
    band,
  });

  it('discounts by the band loss factor', () => {
    expect(exposurePaise([at(75, 'HIGH')])).toBe(350_000n);
    expect(exposurePaise([at(90, 'CRITICAL')])).toBe(700_000n);
    expect(BAND_LOSS_FACTOR.HIGH).toBe(0.35);
    expect(BAND_LOSS_FACTOR.CRITICAL).toBe(0.7);
  });

  it('excludes anything below the score floor', () => {
    expect(exposurePaise([at(EXPOSURE_SCORE_FLOOR - 1, 'HIGH')])).toBe(0n);
    expect(exposurePaise([at(EXPOSURE_SCORE_FLOOR, 'HIGH')])).toBe(350_000n);
  });

  it('counts only money that settled or is in flight', () => {
    expect(exposurePaise([at(90, 'CRITICAL', 'FAILED')])).toBe(0n);
    expect(exposurePaise([at(90, 'CRITICAL', 'REFUNDED')])).toBe(0n);
    expect(exposurePaise([at(90, 'CRITICAL', 'AUTHORIZED')])).toBe(700_000n);
  });

  it('stays in integer arithmetic', () => {
    const total = exposurePaise([at(75, 'HIGH'), at(90, 'CRITICAL')]);
    expect(typeof total).toBe('bigint');
    expect(total).toBe(1_050_000n);
  });
});

describe('customer and portfolio scores', () => {
  it('weights recent transaction risk at the 70th percentile', () => {
    const quiet = customerScore({
      transactionScores: [0, 0, 0, 0, 90],
      chargebackRatio: 0,
      failureRatio: 0,
      maxDeviceSharingDegree: 1,
      tenureDays: 400,
    });
    // One outlier among four quiet payments must not define the account.
    expect(quiet).toBeLessThan(45);
  });

  it('penalises disputes, failures, device sharing and brand-new accounts', () => {
    const clean = customerScore({
      transactionScores: [10],
      chargebackRatio: 0,
      failureRatio: 0,
      maxDeviceSharingDegree: 1,
      tenureDays: 400,
    });
    const dirty = customerScore({
      transactionScores: [10],
      chargebackRatio: 0.05,
      failureRatio: 0.5,
      maxDeviceSharingDegree: 5,
      tenureDays: 0,
    });
    expect(dirty).toBeGreaterThan(clean);
    expect(dirty).toBeLessThanOrEqual(100);
  });

  it('blends the portfolio inputs and stays inside 0-100', () => {
    expect(
      portfolioScore({
        highRiskShare: 0,
        exposureRatio: 0,
        anomalyZScore: 0,
        chargebackDeviation: 0,
        failureDeviation: 0,
      }),
    ).toBe(0);
    expect(
      portfolioScore({
        highRiskShare: 1,
        exposureRatio: 1,
        anomalyZScore: 10,
        chargebackDeviation: 10,
        failureDeviation: 10,
      }),
    ).toBe(100);
  });
});
