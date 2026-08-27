import { zScore } from '@/domain/stats';
import { MS_PER_DAY, MS_PER_MINUTE, lookback } from '@/domain/stats/windows';
import { fromCount, fromZScore } from '../normalize';
import type { RuleDefinition } from '../types';

/**
 * Failure rules. Declines are ordinary; declines arriving in a cluster, or at a rate
 * unlike the account's own, are either an operational fault or someone guessing.
 */

export const FAIL_BURST: RuleDefinition<{
  windowMinutes: number;
  minFailures: number;
  saturationMultiple: number;
}> = {
  id: 'FAIL_BURST',
  name: 'Repeated payment failures in a short window',
  description: 'Four or more failed payment attempts from the same customer within thirty minutes.',
  category: 'FAILURE',
  severity: 'MEDIUM',
  weight: 16,
  alertScope: 'CUSTOMER',
  params: { windowMinutes: 30, minFailures: 4, saturationMultiple: 3 },

  evaluate(context, params = FAIL_BURST.params) {
    const failures = lookback(
      context.recentTransactions,
      context.transaction.createdAt,
      params.windowMinutes * MS_PER_MINUTE,
      (t) => t.createdAt,
    ).filter((t) => t.status === 'FAILED');

    if (failures.length < params.minFailures) return null;

    return {
      ruleId: FAIL_BURST.id,
      normalizedSeverity: fromCount(failures.length, params.minFailures, params.saturationMultiple),
      observedValue: failures.length,
      threshold: params.minFailures,
      baseline: null,
      label: `${failures.length} failed attempts in ${params.windowMinutes} minutes`,
      evidenceRefs: [
        context.transaction.id,
        context.customer.id,
        ...failures.slice(-6).map((t) => t.id),
      ],
    };
  },
};

export const FAIL_RATE_SHIFT: RuleDefinition<{
  sigmaMultiple: number;
  minAttempts: number;
  minBaselineSample: number;
}> = {
  id: 'FAIL_RATE_SHIFT',
  name: 'Failure rate above the customer baseline',
  description:
    "The customer's failure rate over the last 24 hours is more than three standard deviations above their usual rate.",
  category: 'FAILURE',
  severity: 'MEDIUM',
  weight: 12,
  alertScope: 'CUSTOMER',
  params: { sigmaMultiple: 3, minAttempts: 4, minBaselineSample: 5 },

  evaluate(context, params = FAIL_RATE_SHIFT.params) {
    const baseline = context.customerFailureBaseline ?? context.portfolioFailureBaseline;
    if (baseline.sampleSize < params.minBaselineSample || baseline.stdDev <= 0) return null;

    const attempts = lookback(
      context.recentTransactions,
      context.transaction.createdAt,
      MS_PER_DAY,
      (t) => t.createdAt,
    );
    if (attempts.length < params.minAttempts) return null;

    const observed = attempts.filter((t) => t.status === 'FAILED').length / attempts.length;
    const threshold = baseline.mean + params.sigmaMultiple * baseline.stdDev;
    if (observed < threshold) return null;

    const z = zScore(observed, baseline.mean, baseline.stdDev);

    return {
      ruleId: FAIL_RATE_SHIFT.id,
      normalizedSeverity: fromZScore(z, params.sigmaMultiple, params.sigmaMultiple + 4),
      observedValue: Math.round(observed * 1000) / 1000,
      threshold: Math.round(threshold * 1000) / 1000,
      baseline: Math.round(baseline.mean * 1000) / 1000,
      label: `${(observed * 100).toFixed(0)}% of attempts failed in 24 hours against a usual ${(baseline.mean * 100).toFixed(1)}%`,
      evidenceRefs: [context.transaction.id, context.customer.id],
    };
  },
};
