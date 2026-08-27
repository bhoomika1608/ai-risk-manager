import { zScore } from '@/domain/stats';
import { MS_PER_MINUTE, lookback } from '@/domain/stats/windows';
import { fromCount, fromZScore } from '../normalize';
import type { RuleDefinition, TxnInput } from '../types';

/**
 * Amount rules. One looks for a payment unlike the customer's own; the other for the
 * opposite shape — many payments that are too alike to be real shopping.
 */

export const AMT_DEVIATION: RuleDefinition<{ minZScore: number; saturationZScore: number }> = {
  id: 'AMT_DEVIATION',
  name: 'Amount far above the customer average',
  description:
    "The payment is at least three standard deviations above the customer's own 30-day average transaction value.",
  category: 'AMOUNT',
  severity: 'MEDIUM',
  weight: 16,
  alertScope: 'CUSTOMER',
  params: { minZScore: 3, saturationZScore: 7 },

  evaluate(context, params = AMT_DEVIATION.params) {
    const baseline = context.customerBaseline ?? context.portfolioBaseline;
    if (baseline.stdDev <= 0) return null;

    const amount = Number(context.transaction.amountPaise);
    const z = zScore(amount, baseline.mean, baseline.stdDev);
    if (z < params.minZScore) return null;

    const multiple = baseline.mean > 0 ? amount / baseline.mean : 0;

    return {
      ruleId: AMT_DEVIATION.id,
      normalizedSeverity: fromZScore(z, params.minZScore, params.saturationZScore),
      observedValue: amount,
      threshold: Math.round(baseline.mean + params.minZScore * baseline.stdDev),
      baseline: Math.round(baseline.mean),
      label: `Amount is ${multiple.toFixed(1)}x the ${context.customerBaseline ? "customer's" : 'portfolio'} ${baseline.windowDays}-day average`,
      evidenceRefs: [context.transaction.id, context.customer.id],
    };
  },
};

export const AMT_CLUSTER_SMALL: RuleDefinition<{
  windowMinutes: number;
  minCount: number;
  maxAmountPaise: number;
  tolerancePaise: number;
  saturationMultiple: number;
}> = {
  id: 'AMT_CLUSTER_SMALL',
  name: 'Cluster of near-identical small payments',
  description:
    'Eight or more payments of almost the same small amount from one device within fifteen minutes. This is what validating stolen cards looks like.',
  category: 'AMOUNT',
  severity: 'HIGH',
  weight: 20,
  alertScope: 'DEVICE',
  params: {
    windowMinutes: 15,
    minCount: 8,
    maxAmountPaise: 100_000,
    tolerancePaise: 100,
    saturationMultiple: 3,
  },

  evaluate(context, params = AMT_CLUSTER_SMALL.params) {
    // Card testing cycles many instruments through one device, so the device is the
    // subject here, not the account.
    const candidates = lookback(
      context.deviceTransactions,
      context.transaction.createdAt,
      params.windowMinutes * MS_PER_MINUTE,
      (t) => t.createdAt,
    ).filter((t) => Number(t.amountPaise) <= params.maxAmountPaise);

    const cluster = largestAmountCluster(candidates, params.tolerancePaise);
    if (cluster.length < params.minCount) return null;

    return {
      ruleId: AMT_CLUSTER_SMALL.id,
      normalizedSeverity: fromCount(cluster.length, params.minCount, params.saturationMultiple),
      observedValue: cluster.length,
      threshold: params.minCount,
      baseline: null,
      label: `${cluster.length} payments of near-identical value within ${params.windowMinutes} minutes on one device`,
      evidenceRefs: [
        context.transaction.id,
        ...(context.device ? [context.device.id] : []),
        ...cluster.slice(0, 8).map((t) => t.id),
      ],
    };
  },
};

/** Groups by rounded amount and returns the largest group. */
function largestAmountCluster(
  transactions: readonly TxnInput[],
  tolerancePaise: number,
): TxnInput[] {
  const buckets = new Map<number, TxnInput[]>();
  for (const transaction of transactions) {
    const key = Math.round(Number(transaction.amountPaise) / Math.max(1, tolerancePaise));
    const bucket = buckets.get(key);
    if (bucket) bucket.push(transaction);
    else buckets.set(key, [transaction]);
  }

  let largest: TxnInput[] = [];
  for (const bucket of buckets.values()) {
    if (bucket.length > largest.length) largest = bucket;
  }
  return largest;
}
