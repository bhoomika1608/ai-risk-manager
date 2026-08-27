import { MS_PER_HOUR } from '@/domain/stats/windows';
import { fromMultiple } from '../normalize';
import type { RuleDefinition } from '../types';

export const PM_NEW_METHOD_HIGH_VALUE: RuleDefinition<{
  maxMethodAgeHours: number;
  amountPercentile: number;
  saturationMultiple: number;
  floorSeverity: number;
}> = {
  id: 'PM_NEW_METHOD_HIGH_VALUE',
  name: 'High-value payment on a newly added instrument',
  description:
    'A card or UPI handle used for the first time is immediately carrying a payment in the customer’s top 10% of values.',
  category: 'PAYMENT_METHOD',
  severity: 'LOW',
  weight: 10,
  alertScope: 'CUSTOMER',
  params: {
    maxMethodAgeHours: 24,
    amountPercentile: 90,
    saturationMultiple: 3,
    floorSeverity: 0.5,
  },

  evaluate(context, params = PM_NEW_METHOD_HIGH_VALUE.params) {
    const method = context.paymentMethod;
    if (!method) return null;

    // firstUsedAt is derived from the customer's own history, so an instrument they have
    // paid with before never counts as new however recently it was registered.
    const firstUsed = method.firstUsedAt ?? context.transaction.createdAt;
    const ageHours = (context.transaction.createdAt.getTime() - firstUsed.getTime()) / MS_PER_HOUR;
    if (ageHours >= params.maxMethodAgeHours) return null;

    const baseline = context.customerBaseline ?? context.portfolioBaseline;
    const amount = Number(context.transaction.amountPaise);
    if (amount < baseline.p90) return null;

    return {
      ruleId: PM_NEW_METHOD_HIGH_VALUE.id,
      normalizedSeverity: Math.max(
        params.floorSeverity,
        fromMultiple(amount, baseline.p90, 1, params.saturationMultiple),
      ),
      observedValue: amount,
      threshold: Math.round(baseline.p90),
      baseline: Math.round(baseline.mean),
      label: `First use of a ${method.type.toLowerCase()} instrument carrying a payment above the ${params.amountPercentile}th percentile`,
      evidenceRefs: [context.transaction.id, context.customer.id, method.id],
    };
  },
};
