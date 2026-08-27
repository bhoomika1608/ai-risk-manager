import { MS_PER_DAY } from '@/domain/stats/windows';
import { fromCount, fromRatio } from '../normalize';
import type { RuleDefinition } from '../types';

/**
 * Chargeback rules.
 *
 * Disputes arrive weeks after the payment they concern, so unlike every other rule these
 * two are evaluated as of the scoring run rather than as of the transaction. Asking
 * "was a dispute already open when this payment happened" would make them permanently
 * silent; the useful question is whether this entity sits in a dispute pattern now.
 * Rescoring is an explicit, audited action, so a score changing as disputes land is
 * intended behaviour (Rules.md §8.9).
 */

export const CB_HISTORY: RuleDefinition<{
  minRatio: number;
  saturationRatio: number;
  minDisputes: number;
  minTransactions: number;
}> = {
  id: 'CB_HISTORY',
  name: 'Customer has a chargeback history',
  description:
    'At least 2% of this customer’s payments have ended in a dispute, across a meaningful number of transactions.',
  category: 'CHARGEBACK',
  severity: 'MEDIUM',
  weight: 20,
  alertScope: 'CUSTOMER',
  params: { minRatio: 0.02, saturationRatio: 0.1, minDisputes: 1, minTransactions: 8 },

  evaluate(context, params = CB_HISTORY.params) {
    const priorDisputes = context.disputes.filter((dispute) => dispute.openedAt <= context.now);
    if (priorDisputes.length < params.minDisputes) return null;

    const priorTransactions = context.recentTransactions.filter(
      (t) => t.createdAt <= context.transaction.createdAt,
    );
    // A single dispute against three payments is not a 33% chargeback rate in any
    // useful sense; the denominator has to be large enough to mean something.
    if (priorTransactions.length < params.minTransactions) return null;

    const ratio = priorDisputes.length / priorTransactions.length;
    if (ratio < params.minRatio) return null;

    return {
      ruleId: CB_HISTORY.id,
      normalizedSeverity: fromRatio(ratio, params.minRatio, params.saturationRatio),
      observedValue: Math.round(ratio * 1000) / 1000,
      threshold: params.minRatio,
      baseline: null,
      label: `${priorDisputes.length} disputes across ${priorTransactions.length} payments (${(ratio * 100).toFixed(1)}%)`,
      evidenceRefs: [
        context.transaction.id,
        context.customer.id,
        ...priorDisputes.slice(0, 5).map((dispute) => dispute.id),
      ],
    };
  },
};

export const CB_COHORT_RISK: RuleDefinition<{
  minDisputes: number;
  windowDays: number;
  saturationMultiple: number;
}> = {
  id: 'CB_COHORT_RISK',
  name: 'Dispute cluster sharing an attribute',
  description:
    'Three or more disputes in the last fourteen days share an attribute with this payment — the same issuing country, city or device — which points at a compromised batch rather than unrelated complaints.',
  category: 'CHARGEBACK',
  severity: 'HIGH',
  weight: 18,
  // The finding is the cluster, not each payment that touches it.
  alertScope: 'COHORT',
  params: { minDisputes: 3, windowDays: 14, saturationMultiple: 3 },

  evaluate(context, params = CB_COHORT_RISK.params) {
    const cohort = context.disputeCohort;
    if (!cohort) return null;
    if (cohort.count < params.minDisputes) return null;

    return {
      ruleId: CB_COHORT_RISK.id,
      normalizedSeverity: fromCount(cohort.count, params.minDisputes, params.saturationMultiple),
      observedValue: cohort.count,
      threshold: params.minDisputes,
      baseline: null,
      label: `${cohort.count} disputes in ${params.windowDays} days sharing ${cohortLabel(cohort.attribute)} ${cohort.value}`,
      groupKey: `${cohort.attribute}:${cohort.value}`,
      evidenceRefs: [context.transaction.id, context.customer.id, ...cohort.disputeIds.slice(0, 6)],
    };
  },
};

function cohortLabel(attribute: 'BIN_COUNTRY' | 'GEO_CITY' | 'DEVICE'): string {
  switch (attribute) {
    case 'BIN_COUNTRY':
      return 'issuing country';
    case 'GEO_CITY':
      return 'originating city';
    case 'DEVICE':
      return 'device';
  }
}

export const CHARGEBACK_COHORT_WINDOW_MS = 14 * MS_PER_DAY;
