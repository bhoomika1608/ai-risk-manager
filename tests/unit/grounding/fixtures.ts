import type { EvidencePack } from '@/types/evidence';

/**
 * A pack shaped like a real one, small enough to reason about.
 *
 * Fixture-based throughout: the grounding tests must never call a live provider
 * (Rules.md §11), and the point of them is the validator's behaviour on a given
 * response, not the model's behaviour.
 */
export function pack(over: Partial<EvidencePack> = {}): EvidencePack {
  return {
    scope: { type: 'PORTFOLIO' },
    window: { start: '2026-08-15T00:00:00.000Z', end: '2026-08-22T00:00:00.000Z', label: '7d' },
    computed: {
      metrics: {
        compositeScore: { label: 'Composite risk score', display: '72', raw: 72 },
        exposure: { label: 'Fraud exposure', display: '₹2,84,500', raw: '28450000' },
        openAlerts: { label: 'Alerts raised', display: '18', raw: 18 },
      },
      topSignals: [
        {
          ruleId: 'DEV_SHARED_MULTI_CUST',
          ruleName: 'Device shared across multiple customer accounts',
          observedValue: 4,
          threshold: 3,
          baseline: 1,
          label: 'Device used by 4 different customer accounts in 7 days',
          fires: 4,
        },
      ],
      anomalies: [],
    },
    records: {
      transactions: [
        {
          id: 'txn_8f2a1c',
          amountDisplay: '₹2,84,500',
          status: 'CAPTURED',
          createdAt: '2026-08-20T12:00:00.000Z',
          geoCity: 'Mumbai',
          merchantCategory: 'electronics',
          score: 88,
          band: 'CRITICAL',
          deviceId: 'dev_7f31',
          customerId: 'cust_31bd90',
        },
      ],
      customers: [
        {
          id: 'cust_31bd90',
          emailMasked: 'p***@g***',
          city: 'Mumbai',
          segment: 'new',
          tenureDays: 2,
          transactionCount: 11,
        },
      ],
      devices: [
        {
          id: 'dev_7f31',
          type: 'mobile',
          os: 'Android 14',
          firstSeenAt: '2026-08-14T00:00:00.000Z',
          distinctCustomers: 4,
        },
      ],
      alerts: [
        {
          id: 'alr_a0db5cef',
          title: 'Device shared across multiple customer accounts',
          severity: 'CRITICAL',
          entityType: 'DEVICE',
          entityId: 'dev_7f31',
          createdAt: '2026-08-20T13:00:00.000Z',
        },
      ],
      links: [],
    },
    confidence: 0.74,
    truncated: false,
    hash: 'a'.repeat(64),
    ...over,
  };
}
