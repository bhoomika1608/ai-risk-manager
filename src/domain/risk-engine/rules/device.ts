import { MS_PER_HOUR } from '@/domain/stats/windows';
import { fromCount, fromMultiple } from '../normalize';
import type { RuleDefinition } from '../types';

/**
 * Device rules. A device is the closest thing to a physical identity in a card-not-
 * present world, which is why an unfamiliar one carrying real money — or a familiar one
 * carrying several identities — matters more than either fact alone.
 */

export const DEV_NEW_HIGH_VALUE: RuleDefinition<{
  maxDeviceAgeHours: number;
  amountPercentile: number;
  saturationMultiple: number;
  floorSeverity: number;
  minCustomerHistory: number;
}> = {
  id: 'DEV_NEW_HIGH_VALUE',
  name: 'High-value payment from a brand-new device',
  description:
    'An established customer makes a payment in the top 5% of their values from a device first seen less than 24 hours ago.',
  category: 'DEVICE',
  severity: 'HIGH',
  weight: 22,
  alertScope: 'CUSTOMER',
  params: {
    maxDeviceAgeHours: 24,
    amountPercentile: 95,
    saturationMultiple: 3,
    floorSeverity: 0.6,
    minCustomerHistory: 5,
  },

  evaluate(context, params = DEV_NEW_HIGH_VALUE.params) {
    const { device, transaction } = context;
    if (!device) return null;

    // Everyone's first device is new. The signal is an established customer appearing on
    // an unfamiliar one, so this needs a pattern to be unfamiliar against.
    const prior = context.recentTransactions.filter((t) => t.createdAt < transaction.createdAt);
    if (prior.length < params.minCustomerHistory) return null;

    const ageHours = (transaction.createdAt.getTime() - device.firstSeenAt.getTime()) / MS_PER_HOUR;
    if (ageHours < 0 || ageHours >= params.maxDeviceAgeHours) return null;

    const baseline = context.customerBaseline ?? context.portfolioBaseline;
    const amount = Number(transaction.amountPaise);
    if (amount < baseline.p95) return null;

    // Severity floors at the boolean condition, then rises with how far past p95 it is.
    const magnitude = fromMultiple(amount, baseline.p95, 1, params.saturationMultiple);

    return {
      ruleId: DEV_NEW_HIGH_VALUE.id,
      normalizedSeverity: Math.max(params.floorSeverity, magnitude),
      observedValue: amount,
      threshold: Math.round(baseline.p95),
      baseline: Math.round(baseline.mean),
      label: `Payment above the ${params.amountPercentile}th percentile from a device first seen ${ageHours.toFixed(1)} hours earlier`,
      evidenceRefs: [transaction.id, context.customer.id, device.id],
    };
  },
};

export const DEV_SHARED_MULTI_CUST: RuleDefinition<{
  minCustomers: number;
  saturationCustomers: number;
  windowDays: number;
}> = {
  id: 'DEV_SHARED_MULTI_CUST',
  name: 'Device shared across multiple customer accounts',
  description:
    'One device has been used by three or more different customer accounts in the last seven days. Households share devices; three separate accounts in a week usually means one person behind several identities.',
  category: 'NETWORK',
  severity: 'CRITICAL',
  weight: 24,
  alertScope: 'DEVICE',
  params: { minCustomers: 3, saturationCustomers: 5, windowDays: 7 },

  evaluate(context, params = DEV_SHARED_MULTI_CUST.params) {
    const usage = context.deviceUsage;
    if (!usage) return null;
    if (usage.distinctCustomers7d < params.minCustomers) return null;

    return {
      ruleId: DEV_SHARED_MULTI_CUST.id,
      normalizedSeverity: fromCount(
        usage.distinctCustomers7d,
        params.minCustomers,
        params.saturationCustomers / params.minCustomers,
      ),
      observedValue: usage.distinctCustomers7d,
      threshold: params.minCustomers,
      baseline: 1,
      label: `Device used by ${usage.distinctCustomers7d} different customer accounts in ${params.windowDays} days`,
      evidenceRefs: [
        context.transaction.id,
        usage.deviceId,
        ...usage.distinctCustomerIds.slice(0, 6),
      ],
    };
  },
};

export const NET_LINKED_CLUSTER: RuleDefinition<{
  minSize: number;
  saturationSize: number;
  maxFormationHours: number;
}> = {
  id: 'NET_LINKED_CLUSTER',
  name: 'Account belongs to a rapidly formed cluster',
  description:
    'The customer is one of three or more accounts linked by a shared device, network or instrument, all created within 72 hours of each other.',
  category: 'NETWORK',
  severity: 'HIGH',
  weight: 20,
  // The ring is the finding. Alerting once per member would report the same cluster four
  // times and push everything else down the queue.
  alertScope: 'COHORT',
  params: { minSize: 3, saturationSize: 5, maxFormationHours: 72 },

  evaluate(context, params = NET_LINKED_CLUSTER.params) {
    const cluster = context.cluster;
    if (!cluster) return null;
    if (cluster.size < params.minSize) return null;
    if (cluster.formationSpanHours > params.maxFormationHours) return null;

    return {
      ruleId: NET_LINKED_CLUSTER.id,
      normalizedSeverity: fromCount(
        cluster.size,
        params.minSize,
        params.saturationSize / params.minSize,
      ),
      observedValue: cluster.size,
      threshold: params.minSize,
      baseline: 1,
      label: `${cluster.size} linked accounts created within ${cluster.formationSpanHours.toFixed(0)} hours, connected by ${cluster.linkTypes.join(' and ').toLowerCase().replaceAll('_', ' ')}`,
      // memberIds is sorted, so the first member is a stable name for the cluster.
      groupKey: `CLUSTER:${cluster.memberIds[0] ?? context.customer.id}`,
      evidenceRefs: [context.transaction.id, ...cluster.memberIds.slice(0, 6)],
    };
  },
};
