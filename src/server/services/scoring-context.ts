import 'server-only';
import { MS_PER_DAY, lookback } from '@/domain/stats/windows';
import { rollingCount } from '@/domain/stats';
import {
  BASELINE_METRICS,
  buildBaseline,
  buildCustomerBaseline,
  CUSTOMER_WINDOW_DAYS,
  PORTFOLIO_WINDOW_DAYS,
} from '@/domain/stats/baselines';
import type {
  BaselineStats,
  ClusterInfo,
  DeviceInput,
  DeviceUsage,
  DisputeCohort,
  DisputeInput,
  EvaluationContext,
  PaymentMethodInput,
  TxnInput,
  CustomerInput,
} from '@/domain/risk-engine/types';

/**
 * Assembles the pure inputs each rule needs (Architecture.md §5).
 *
 * Everything a rule sees is prepared here, once, so the rules stay free of I/O and the
 * scoring pass stays a single sweep over the data.
 */

const DEVICE_SHARING_WINDOW_MS = 7 * MS_PER_DAY;
const RECENT_WINDOW_MS = 90 * MS_PER_DAY;
const COHORT_WINDOW_MS = 14 * MS_PER_DAY;
/** Disputes arrive up to about two months after the payment they concern. */
const MAX_CHARGEBACK_LAG_MS = 65 * MS_PER_DAY;

export interface WorldIndex {
  customers: Map<string, CustomerInput>;
  devices: Map<string, DeviceInput>;
  paymentMethods: Map<
    string,
    { id: string; type: string; fingerprint: string; binCountry: string | null }
  >;
  transactionsByCustomer: Map<string, TxnInput[]>;
  transactionsByDevice: Map<string, TxnInput[]>;
  disputesByCustomer: Map<string, DisputeInput[]>;
  methodFirstUsedAt: Map<string, Date>;
  clusters: Map<string, ClusterInfo>;
  portfolioBaselines: {
    amount: BaselineStats;
    dailyCount: BaselineStats;
    failureRate: BaselineStats;
  };
  cohortIndex: CohortIndex;
}

/** Attribute values that carry an unusual concentration of disputes. */
export interface CohortIndex {
  binCountry: Map<string, DisputeCohort>;
  geoCity: Map<string, DisputeCohort>;
  device: Map<string, DisputeCohort>;
}

export function methodUsageKey(customerId: string, paymentMethodId: string): string {
  return `${customerId}|${paymentMethodId}`;
}

export function buildPortfolioBaselines(
  transactions: readonly TxnInput[],
): WorldIndex['portfolioBaselines'] {
  const amounts = transactions.map((t) => Number(t.amountPaise));

  const perCustomerPerDay = new Map<string, number>();
  for (const transaction of transactions) {
    const key = `${transaction.customerId}|${Math.floor(transaction.createdAt.getTime() / MS_PER_DAY)}`;
    perCustomerPerDay.set(key, (perCustomerPerDay.get(key) ?? 0) + 1);
  }

  const failureByCustomer = new Map<string, { failed: number; total: number }>();
  for (const transaction of transactions) {
    const entry = failureByCustomer.get(transaction.customerId) ?? { failed: 0, total: 0 };
    entry.total += 1;
    if (transaction.status === 'FAILED') entry.failed += 1;
    failureByCustomer.set(transaction.customerId, entry);
  }

  return {
    amount: buildBaseline(BASELINE_METRICS.amount, amounts, PORTFOLIO_WINDOW_DAYS),
    dailyCount: buildBaseline(
      BASELINE_METRICS.dailyCount,
      [...perCustomerPerDay.values()],
      PORTFOLIO_WINDOW_DAYS,
    ),
    failureRate: buildBaseline(
      BASELINE_METRICS.failureRate,
      [...failureByCustomer.values()].map((entry) => entry.failed / entry.total),
      PORTFOLIO_WINDOW_DAYS,
    ),
  };
}

export interface CustomerBaselines {
  amount: BaselineStats | null;
  dailyCount: BaselineStats | null;
  failureRate: BaselineStats | null;
}

/**
 * Baselines from the customer's own recent history, as of a point in time. Below the
 * minimum sample these are null and the caller falls back to the portfolio (PRD RS-3).
 */
export function buildCustomerBaselines(
  history: readonly TxnInput[],
  asOf: Date,
): CustomerBaselines {
  const window = lookback(history, asOf, CUSTOMER_WINDOW_DAYS * MS_PER_DAY, (t) => t.createdAt);
  if (window.length === 0) return { amount: null, dailyCount: null, failureRate: null };

  const perDay = new Map<number, number>();
  const perDayFailures = new Map<number, number>();
  for (const transaction of window) {
    const day = Math.floor(transaction.createdAt.getTime() / MS_PER_DAY);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    if (transaction.status === 'FAILED')
      perDayFailures.set(day, (perDayFailures.get(day) ?? 0) + 1);
  }

  const dailyRates = [...perDay.entries()].map(
    ([day, count]) => (perDayFailures.get(day) ?? 0) / count,
  );

  return {
    amount: buildCustomerBaseline(
      BASELINE_METRICS.amount,
      window.map((t) => Number(t.amountPaise)),
    ),
    dailyCount: buildCustomerBaseline(BASELINE_METRICS.dailyCount, [...perDay.values()]),
    failureRate: buildCustomerBaseline(BASELINE_METRICS.failureRate, dailyRates),
  };
}

/** Distinct customers on a device in the trailing seven days, as of a transaction. */
export function deviceUsageAt(
  device: DeviceInput,
  deviceTransactions: readonly TxnInput[],
  asOf: Date,
): DeviceUsage {
  const window = lookback(deviceTransactions, asOf, DEVICE_SHARING_WINDOW_MS, (t) => t.createdAt);
  const customers = [...new Set(window.map((t) => t.customerId))].sort();

  return {
    deviceId: device.id,
    firstSeenAt: device.firstSeenAt,
    distinctCustomers7d: customers.length,
    distinctCustomerIds: customers,
  };
}

export interface CohortSource {
  disputeId: string;
  openedAt: Date;
  binCountry: string | null;
  geoCity: string;
  deviceId: string | null;
}

/**
 * Finds attribute values whose dispute concentration is genuinely unusual.
 *
 * A raw count is not enough: most cards in this portfolio are issued in India, so a
 * fortnight always contains several Indian-issued disputes. Requiring the dispute rate
 * for a value to be a multiple of the portfolio rate is what separates a compromised BIN
 * range from the ordinary background.
 */
export function buildCohortIndex(
  disputes: readonly CohortSource[],
  exposure: {
    binCountry: Map<string, number>;
    geoCity: Map<string, number>;
    device: Map<string, number>;
    totalTransactions: number;
  },
  options: { minDisputes?: number; minLift?: number; maxReach?: number } = {},
): CohortIndex {
  const minDisputes = options.minDisputes ?? 3;
  // Five times the portfolio rate. Three was not enough separation: a low-volume city
  // accumulates a couple of ordinary disputes and clears it by luck alone.
  const minLift = options.minLift ?? 5;
  // A cohort spanning more payments than this is not a finding an analyst can work.
  const maxReach = options.maxReach ?? 500;
  const portfolioRate = disputes.length / Math.max(1, exposure.totalTransactions);

  const build = (
    keyOf: (source: CohortSource) => string | null,
    attribute: DisputeCohort['attribute'],
    denominators: Map<string, number>,
  ): Map<string, DisputeCohort> => {
    const grouped = new Map<string, CohortSource[]>();
    for (const dispute of disputes) {
      const key = keyOf(dispute);
      if (!key) continue;
      const bucket = grouped.get(key);
      if (bucket) bucket.push(dispute);
      else grouped.set(key, [dispute]);
    }

    const out = new Map<string, DisputeCohort>();
    for (const [value, group] of grouped) {
      const sorted = [...group].sort((a, b) => a.openedAt.getTime() - b.openedAt.getTime());
      const peak = rollingCount(
        sorted.map((entry) => entry.openedAt.getTime()),
        COHORT_WINDOW_MS,
      );
      if (peak < minDisputes) continue;

      const denominator = denominators.get(value) ?? 0;
      if (denominator === 0 || denominator > maxReach) continue;
      const lift = portfolioRate > 0 ? group.length / denominator / portfolioRate : 0;
      if (lift < minLift) continue;

      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      if (!first || !last) continue;

      out.set(value, {
        attribute,
        value,
        disputeIds: sorted.map((entry) => entry.disputeId),
        count: peak,
        // Payments that could plausibly belong to the disputed batch: anything from the
        // maximum chargeback lag before the first dispute up to the last one.
        exposureWindow: {
          start: new Date(first.openedAt.getTime() - MAX_CHARGEBACK_LAG_MS),
          end: last.openedAt,
        },
      });
    }
    return out;
  };

  return {
    binCountry: build((source) => source.binCountry, 'BIN_COUNTRY', exposure.binCountry),
    geoCity: build((source) => source.geoCity, 'GEO_CITY', exposure.geoCity),
    device: build((source) => source.deviceId, 'DEVICE', exposure.device),
  };
}

/** The strongest cohort this transaction belongs to, if any. */
export function cohortFor(
  index: CohortIndex,
  transaction: TxnInput,
  binCountry: string | null,
): DisputeCohort | null {
  const candidates = [
    binCountry ? index.binCountry.get(binCountry) : undefined,
    index.geoCity.get(transaction.geoCity),
    transaction.deviceId ? index.device.get(transaction.deviceId) : undefined,
  ].filter((cohort): cohort is DisputeCohort => Boolean(cohort));

  const inWindow = candidates.filter(
    (cohort) =>
      transaction.createdAt >= cohort.exposureWindow.start &&
      transaction.createdAt <= cohort.exposureWindow.end,
  );
  if (inWindow.length === 0) return null;
  return inWindow.reduce((best, candidate) => (candidate.count > best.count ? candidate : best));
}

export interface ContextInput {
  transaction: TxnInput;
  index: WorldIndex;
  customerBaselines: CustomerBaselines;
  now: Date;
}

export function buildEvaluationContext(input: ContextInput): EvaluationContext | null {
  const { transaction, index, customerBaselines, now } = input;

  const customer = index.customers.get(transaction.customerId);
  if (!customer) return null;

  const history = index.transactionsByCustomer.get(transaction.customerId) ?? [];
  const recentTransactions = lookback(
    history,
    transaction.createdAt,
    RECENT_WINDOW_MS,
    (t) => t.createdAt,
  );

  const device = transaction.deviceId ? (index.devices.get(transaction.deviceId) ?? null) : null;
  const deviceTransactions = transaction.deviceId
    ? (index.transactionsByDevice.get(transaction.deviceId) ?? [])
    : [];

  const method = index.paymentMethods.get(transaction.paymentMethodId);
  const paymentMethod: PaymentMethodInput | null = method
    ? {
        id: method.id,
        type: method.type,
        fingerprint: method.fingerprint,
        binCountry: method.binCountry,
        firstUsedAt:
          index.methodFirstUsedAt.get(methodUsageKey(transaction.customerId, method.id)) ?? null,
      }
    : null;

  return {
    transaction,
    customer,
    customerBaseline: customerBaselines.amount,
    customerCountBaseline: customerBaselines.dailyCount,
    customerFailureBaseline: customerBaselines.failureRate,
    portfolioBaseline: index.portfolioBaselines.amount,
    portfolioCountBaseline: index.portfolioBaselines.dailyCount,
    portfolioFailureBaseline: index.portfolioBaselines.failureRate,
    recentTransactions,
    device,
    deviceUsage: device ? deviceUsageAt(device, deviceTransactions, transaction.createdAt) : null,
    deviceTransactions,
    paymentMethod,
    disputes: index.disputesByCustomer.get(transaction.customerId) ?? [],
    disputeCohort: cohortFor(index.cohortIndex, transaction, paymentMethod?.binCountry ?? null),
    cluster: index.clusters.get(transaction.customerId) ?? null,
    now,
  };
}
