import type {
  BaselineStats,
  EvaluationContext,
  TxnInput,
  TransactionStatus,
} from '@/domain/risk-engine/types';

/**
 * Context builder for rule tests. Defaults describe an unremarkable customer, so each
 * test only states the one thing it is exercising.
 */

export const NOW = new Date('2026-08-22T12:00:00.000Z');
export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

export const baseline = (over: Partial<BaselineStats> = {}): BaselineStats => ({
  metric: 'transaction_amount_paise',
  mean: 100_000,
  stdDev: 20_000,
  p90: 130_000,
  p95: 150_000,
  sampleSize: 20,
  windowDays: 30,
  ...over,
});

let counter = 0;
export function txn(over: Partial<TxnInput> = {}): TxnInput {
  counter += 1;
  return {
    id: `txn_${counter.toString(16).padStart(6, '0')}`,
    customerId: 'cust_000001',
    deviceId: 'dev_0001',
    paymentMethodId: 'pm_000001',
    amountPaise: 100_000n,
    status: 'CAPTURED' as TransactionStatus,
    createdAt: NOW,
    ipSubnet: '103.42.19.0/24',
    geoCountry: 'IN',
    geoCity: 'Mumbai',
    lat: 19.076,
    lon: 72.8777,
    attemptNumber: 1,
    merchantCategory: 'fashion',
    ...over,
  };
}

/** `count` transactions ending at `endingAt`, spaced `gapMs` apart. */
export function series(
  count: number,
  endingAt: Date,
  gapMs: number,
  over: Partial<TxnInput> = {},
): TxnInput[] {
  return Array.from({ length: count }, (_, index) =>
    txn({ ...over, createdAt: new Date(endingAt.getTime() - (count - 1 - index) * gapMs) }),
  );
}

/**
 * Overrides accept `undefined` explicitly. Indexing a fixture array yields
 * `T | undefined` under noUncheckedIndexedAccess, and under exactOptionalPropertyTypes a
 * plain Partial<> would reject that — every call site would need a non-null assertion.
 */
type ContextOverrides = { [K in keyof EvaluationContext]?: EvaluationContext[K] | undefined };

export function context(over: ContextOverrides = {}): EvaluationContext {
  const transaction = over.transaction ?? txn();
  const recentTransactions = over.recentTransactions ?? [transaction];

  const base: EvaluationContext = {
    transaction,
    customer: {
      id: 'cust_000001',
      createdAt: new Date(NOW.getTime() - 400 * DAY),
      country: 'IN',
      city: 'Mumbai',
      segment: 'regular',
      tenureDays: 400,
    },
    customerBaseline: baseline(),
    customerCountBaseline: baseline({
      metric: 'daily_transaction_count',
      mean: 1,
      stdDev: 0.5,
      sampleSize: 20,
    }),
    customerFailureBaseline: baseline({
      metric: 'failure_rate',
      mean: 0.04,
      stdDev: 0.03,
      sampleSize: 20,
    }),
    portfolioBaseline: baseline({
      mean: 200_000,
      stdDev: 400_000,
      p90: 600_000,
      p95: 900_000,
      windowDays: 90,
    }),
    portfolioCountBaseline: baseline({
      metric: 'daily_transaction_count',
      mean: 1.2,
      stdDev: 0.6,
      windowDays: 90,
    }),
    portfolioFailureBaseline: baseline({
      metric: 'failure_rate',
      mean: 0.04,
      stdDev: 0.03,
      windowDays: 90,
    }),
    recentTransactions,
    device: { id: 'dev_0001', firstSeenAt: new Date(NOW.getTime() - 300 * DAY), lastSeenAt: NOW },
    deviceUsage: {
      deviceId: 'dev_0001',
      firstSeenAt: new Date(NOW.getTime() - 300 * DAY),
      distinctCustomers7d: 1,
      distinctCustomerIds: ['cust_000001'],
    },
    deviceTransactions: recentTransactions,
    paymentMethod: {
      id: 'pm_000001',
      type: 'CARD',
      fingerprint: 'cf_000001',
      binCountry: 'IN',
      firstUsedAt: new Date(NOW.getTime() - 200 * DAY),
    },
    disputes: [],
    disputeCohort: null,
    cluster: null,
    now: NOW,
  };

  // Applied rather than spread: a spread would write an explicit `undefined` over a
  // required field, which exactOptionalPropertyTypes correctly refuses.
  for (const [key, value] of Object.entries(over)) {
    if (value !== undefined) Reflect.set(base, key, value);
  }
  return base;
}
