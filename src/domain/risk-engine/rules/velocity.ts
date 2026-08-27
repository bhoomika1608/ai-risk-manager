import { rollingCount, zScore } from '@/domain/stats';
import { MS_PER_DAY, MS_PER_MINUTE, lookback } from '@/domain/stats/windows';
import { fromCount, fromZScore } from '../normalize';
import type { RuleDefinition } from '../types';

/**
 * Velocity rules. Both measure how fast an account is transacting, at two very
 * different timescales: a burst inside minutes, and a day that is unlike its own days.
 */

export const VEL_BURST_10M: RuleDefinition<{
  windowMinutes: number;
  minAttempts: number;
  saturationMultiple: number;
}> = {
  id: 'VEL_BURST_10M',
  name: 'Transaction burst in 10 minutes',
  description:
    'Five or more payment attempts from the same customer within ten minutes. People rarely pay this fast; scripts do.',
  category: 'VELOCITY',
  severity: 'HIGH',
  weight: 18,
  alertScope: 'CUSTOMER',
  params: { windowMinutes: 10, minAttempts: 5, saturationMultiple: 3 },

  evaluate(context, params = VEL_BURST_10M.params) {
    const windowMs = params.windowMinutes * MS_PER_MINUTE;

    const inWindow = lookback(
      context.recentTransactions,
      context.transaction.createdAt,
      windowMs,
      (t) => t.createdAt,
    );
    const observed = rollingCount(
      inWindow.map((t) => t.createdAt.getTime()),
      windowMs,
    );
    if (observed < params.minAttempts) return null;

    return {
      ruleId: VEL_BURST_10M.id,
      normalizedSeverity: fromCount(observed, params.minAttempts, params.saturationMultiple),
      observedValue: observed,
      threshold: params.minAttempts,
      baseline: null,
      label: `${observed} payment attempts in ${params.windowMinutes} minutes`,
      evidenceRefs: [
        context.transaction.id,
        context.customer.id,
        ...inWindow.slice(-8).map((t) => t.id),
      ],
    };
  },
};

export const VEL_DAILY_SPIKE: RuleDefinition<{ sigmaMultiple: number; minBaselineSample: number }> =
  {
    id: 'VEL_DAILY_SPIKE',
    name: 'Daily transaction count spike',
    description:
      "The customer's payment count over the last 24 hours is more than three standard deviations above their own daily average.",
    category: 'VELOCITY',
    severity: 'MEDIUM',
    weight: 12,
    alertScope: 'CUSTOMER',
    params: { sigmaMultiple: 3, minBaselineSample: 5 },

    evaluate(context, params = VEL_DAILY_SPIKE.params) {
      const baseline = context.customerCountBaseline ?? context.portfolioCountBaseline;
      if (baseline.sampleSize < params.minBaselineSample || baseline.stdDev <= 0) return null;

      const dayTransactions = lookback(
        context.recentTransactions,
        context.transaction.createdAt,
        MS_PER_DAY,
        (t) => t.createdAt,
      );
      const observed = dayTransactions.length;
      const threshold = baseline.mean + params.sigmaMultiple * baseline.stdDev;
      if (observed < threshold) return null;

      const z = zScore(observed, baseline.mean, baseline.stdDev);

      return {
        ruleId: VEL_DAILY_SPIKE.id,
        normalizedSeverity: fromZScore(z, params.sigmaMultiple, params.sigmaMultiple + 4),
        observedValue: observed,
        threshold: Math.round(threshold * 100) / 100,
        baseline: Math.round(baseline.mean * 100) / 100,
        label: `${observed} payments in 24 hours against a daily average of ${baseline.mean.toFixed(1)}`,
        evidenceRefs: [
          context.transaction.id,
          context.customer.id,
          ...dayTransactions.slice(-6).map((t) => t.id),
        ],
      };
    },
  };
