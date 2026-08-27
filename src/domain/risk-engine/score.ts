import type { RiskBand } from '@/types';
import { clamp, percentile } from '@/domain/stats';
import type { BaselineStats, ScoreResult, SignalResult } from './types';

/**
 * The aggregation formula (PRD RS-1). This is the only implementation of it in the
 * codebase — the UI, the API and the AI tier all read the stored result rather than
 * recomputing (Rules.md §8.5).
 *
 *   raw   = Σ (weight × normalizedSeverity)
 *   score = round(100 × (1 − exp(−raw / K)))            K = 42
 *   band  = Low 0–29 · Elevated 30–59 · High 60–84 · Critical 85–100
 *
 * The saturating curve stops a pile-up of weak signals reaching Critical while letting
 * two strong ones get there.
 */

export const SATURATION_CONSTANT = 42;
export const RULE_SET_VERSION_DEFAULT = 'v1';

export const BAND_BOUNDARIES = {
  LOW: { min: 0, max: 29 },
  ELEVATED: { min: 30, max: 59 },
  HIGH: { min: 60, max: 84 },
  CRITICAL: { min: 85, max: 100 },
} as const;

/** Weight lookup is supplied by the caller so tuned weights come from the Rule table. */
export type WeightLookup = (ruleId: string) => number;

export function rawScore(signals: readonly SignalResult[], weightOf: WeightLookup): number {
  return signals.reduce(
    (sum, signal) => sum + weightOf(signal.ruleId) * clamp(signal.normalizedSeverity, 0, 1),
    0,
  );
}

export function toScore(raw: number): number {
  return Math.round(100 * (1 - Math.exp(-raw / SATURATION_CONSTANT)));
}

export function toBand(score: number): RiskBand {
  if (score >= BAND_BOUNDARIES.CRITICAL.min) return 'CRITICAL';
  if (score >= BAND_BOUNDARIES.HIGH.min) return 'HIGH';
  if (score >= BAND_BOUNDARIES.ELEVATED.min) return 'ELEVATED';
  return 'LOW';
}

/**
 * Confidence is computed, never chosen (PRD AI-7). It reflects how much the evidence
 * supports the score: how complete the customer's history is, how many independent
 * signals agree, and whether a personal baseline existed at all.
 */
export function computeConfidence(input: {
  signals: readonly SignalResult[];
  customerBaseline: BaselineStats | null;
  historyCount: number;
}): number {
  const { signals, customerBaseline, historyCount } = input;
  if (signals.length === 0) return 1;

  // A personal baseline is worth more than a portfolio fallback (PRD RS-3).
  const baselineQuality = customerBaseline ? 1 : 0.55;
  // Evidence depth saturates around a quarter's worth of ordinary activity.
  const historyQuality = clamp(historyCount / 20, 0.3, 1);
  // Independent signals agreeing raise confidence; a lone weak signal does not.
  const agreement = clamp(0.55 + 0.15 * (signals.length - 1), 0, 1);

  return round2(clamp(baselineQuality * historyQuality * agreement, 0.05, 0.99));
}

export function aggregate(input: {
  signals: readonly SignalResult[];
  weightOf: WeightLookup;
  customerBaseline: BaselineStats | null;
  historyCount: number;
  ruleSetVersion?: string;
}): ScoreResult {
  const signals = [...input.signals].sort(
    (a, b) =>
      input.weightOf(b.ruleId) * b.normalizedSeverity -
      input.weightOf(a.ruleId) * a.normalizedSeverity,
  );

  const score = toScore(rawScore(signals, input.weightOf));

  return {
    score,
    band: toBand(score),
    confidence: computeConfidence({
      signals,
      customerBaseline: input.customerBaseline,
      historyCount: input.historyCount,
    }),
    signals,
    ruleSetVersion: input.ruleSetVersion ?? RULE_SET_VERSION_DEFAULT,
  };
}

/**
 * Fraud exposure (PRD §6.1). Published and fixed: only settled or in-flight money at a
 * score of 70 or above counts, discounted by the band's loss factor. Shown in the UI
 * beside the formula, because an unexplained rupee figure is worse than none.
 */
export const EXPOSURE_SCORE_FLOOR = 70;
export const BAND_LOSS_FACTOR: Record<RiskBand, number> = {
  LOW: 0,
  ELEVATED: 0,
  HIGH: 0.35,
  CRITICAL: 0.7,
};

const EXPOSED_STATUSES = new Set(['CAPTURED', 'AUTHORIZED']);

export function exposurePaise(
  transactions: ReadonlyArray<{
    amountPaise: bigint;
    status: string;
    score: number;
    band: RiskBand;
  }>,
): bigint {
  let total = 0n;
  for (const transaction of transactions) {
    if (transaction.score < EXPOSURE_SCORE_FLOOR) continue;
    if (!EXPOSED_STATUSES.has(transaction.status)) continue;
    const factor = BAND_LOSS_FACTOR[transaction.band];
    if (factor <= 0) continue;
    // Basis points keep the discount in integer arithmetic; money never touches a float.
    total += (transaction.amountPaise * BigInt(Math.round(factor * 10_000))) / 10_000n;
  }
  return total;
}

/**
 * Customer risk score (PRD RS-4): a deterministic blend of how their recent transactions
 * scored, their dispute and failure history, how widely their device is shared, and how
 * new the account is.
 */
export const CUSTOMER_SCORE_WEIGHTS = {
  recentTransactions: 0.5,
  chargebackRatio: 0.2,
  failureRatio: 0.1,
  deviceSharing: 0.12,
  tenurePenalty: 0.08,
} as const;

const TENURE_PENALTY_DAYS = 30;
const CHARGEBACK_SATURATION = 0.05;
const FAILURE_SATURATION = 0.5;
const DEVICE_SHARING_SATURATION = 4;

export function customerScore(input: {
  transactionScores: readonly number[];
  chargebackRatio: number;
  failureRatio: number;
  maxDeviceSharingDegree: number;
  tenureDays: number;
}): number {
  // The 70th percentile, so a handful of risky payments is not averaged away by routine
  // ones, while a single outlier does not define the account either.
  const recent = input.transactionScores.length > 0 ? percentile(input.transactionScores, 0.7) : 0;

  const blended =
    CUSTOMER_SCORE_WEIGHTS.recentTransactions * recent +
    CUSTOMER_SCORE_WEIGHTS.chargebackRatio *
      100 *
      clamp(input.chargebackRatio / CHARGEBACK_SATURATION, 0, 1) +
    CUSTOMER_SCORE_WEIGHTS.failureRatio *
      100 *
      clamp(input.failureRatio / FAILURE_SATURATION, 0, 1) +
    CUSTOMER_SCORE_WEIGHTS.deviceSharing *
      100 *
      clamp((input.maxDeviceSharingDegree - 1) / DEVICE_SHARING_SATURATION, 0, 1) +
    CUSTOMER_SCORE_WEIGHTS.tenurePenalty *
      100 *
      clamp((TENURE_PENALTY_DAYS - input.tenureDays) / TENURE_PENALTY_DAYS, 0, 1);

  return Math.round(clamp(blended, 0, 100));
}

/**
 * Portfolio composite score (PRD RS-5): the share of risky volume, money exposed,
 * anomaly pressure, and how far disputes and failures sit from their own baselines.
 */
export const PORTFOLIO_SCORE_WEIGHTS = {
  highRiskShare: 0.3,
  exposureRatio: 0.25,
  anomalyPressure: 0.2,
  chargebackDeviation: 0.15,
  failureDeviation: 0.1,
} as const;

const HIGH_RISK_SHARE_SATURATION = 0.1;
const EXPOSURE_RATIO_SATURATION = 0.08;
const ANOMALY_Z_SATURATION = 4;
const DEVIATION_SATURATION = 2;

export function portfolioScore(input: {
  highRiskShare: number;
  exposureRatio: number;
  anomalyZScore: number;
  chargebackDeviation: number;
  failureDeviation: number;
}): number {
  const blended =
    PORTFOLIO_SCORE_WEIGHTS.highRiskShare *
      100 *
      clamp(input.highRiskShare / HIGH_RISK_SHARE_SATURATION, 0, 1) +
    PORTFOLIO_SCORE_WEIGHTS.exposureRatio *
      100 *
      clamp(input.exposureRatio / EXPOSURE_RATIO_SATURATION, 0, 1) +
    PORTFOLIO_SCORE_WEIGHTS.anomalyPressure *
      100 *
      clamp(input.anomalyZScore / ANOMALY_Z_SATURATION, 0, 1) +
    PORTFOLIO_SCORE_WEIGHTS.chargebackDeviation *
      100 *
      clamp(input.chargebackDeviation / DEVIATION_SATURATION, 0, 1) +
    PORTFOLIO_SCORE_WEIGHTS.failureDeviation *
      100 *
      clamp(input.failureDeviation / DEVIATION_SATURATION, 0, 1);

  return Math.round(clamp(blended, 0, 100));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
