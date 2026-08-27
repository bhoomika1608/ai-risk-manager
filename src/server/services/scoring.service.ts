import 'server-only';
import { db } from '@/lib/db';
import { logger } from '@/lib/logger';
import { evaluateAll, weightLookup } from '@/domain/risk-engine/registry';
import { aggregate, customerScore, toBand } from '@/domain/risk-engine/score';
import type { DisputeInput, TxnInput } from '@/domain/risk-engine/types';
import {
  buildCohortIndex,
  buildCustomerBaselines,
  buildEvaluationContext,
  buildPortfolioBaselines,
  methodUsageKey,
  type CohortSource,
  type WorldIndex,
} from './scoring-context';
import { loadClusters } from './graph.service';
import { assertRegistryMatchesDatabase, loadRuleConfig } from './rule-config.service';

/**
 * The scoring pass (Architecture.md §9).
 *
 * One sweep: load, index, build baselines, evaluate every rule against every
 * transaction, persist the score and its decomposition. Nothing here calls a model —
 * every number the product displays originates in this file's output.
 */

const BATCH_SIZE = 5_000;

export interface ScoringRunResult {
  asOf: Date;
  ruleSetVersion: string;
  transactionsScored: number;
  signalsWritten: number;
  scoredWithSignals: number;
  durationMs: number;
}

export interface ScoringOptions {
  /**
   * The instant the run judges the world from. Defaults to the newest transaction so a
   * run is reproducible: taking the wall clock would make two runs of the same data
   * disagree about how old a device is (NFR-6).
   */
  asOf?: Date;
  ruleSetVersion?: string;
}

export async function runScoring(options: ScoringOptions = {}): Promise<ScoringRunResult> {
  const startedAt = performance.now();

  await assertRegistryMatchesDatabase();
  const ruleConfig = await loadRuleConfig();
  const weightOf = weightLookup(
    new Map([...ruleConfig].map(([id, config]) => [id, config.weight])),
  );

  const index = await loadWorldIndex();
  const transactions = [...index.transactionsByCustomer.values()].flat();
  const asOf = options.asOf ?? newestTimestamp(transactions);
  const ruleSetVersion = options.ruleSetVersion ?? process.env.RULE_SET_VERSION ?? 'v1';

  const scoreRows: Array<{
    id: string;
    transactionId: string;
    score: number;
    band: ReturnType<typeof toBand>;
    confidence: number;
    ruleSetVersion: string;
    computedAt: Date;
  }> = [];
  const signalRows: Array<{
    id: string;
    transactionId: string;
    ruleId: string;
    normalizedSeverity: number;
    weight: number;
    observedValue: number;
    threshold: number;
    baseline: number | null;
    label: string;
    groupKey: string | null;
    evidenceRefs: string[];
    createdAt: Date;
  }> = [];

  for (const history of index.transactionsByCustomer.values()) {
    for (const transaction of history) {
      // Baselines are rebuilt per transaction so each is judged against what the
      // customer looked like at that moment, not against their whole history.
      const customerBaselines = buildCustomerBaselines(
        history.filter((candidate) => candidate.createdAt < transaction.createdAt),
        transaction.createdAt,
      );

      const context = buildEvaluationContext({ transaction, index, customerBaselines, now: asOf });
      if (!context) continue;

      const signals = evaluateAll(context, ruleConfig);
      const result = aggregate({
        signals,
        weightOf,
        customerBaseline: customerBaselines.amount,
        historyCount: context.recentTransactions.length,
        ruleSetVersion,
      });

      scoreRows.push({
        id: `rsk_${transaction.id.slice(4)}`,
        transactionId: transaction.id,
        score: result.score,
        band: result.band,
        confidence: result.confidence,
        ruleSetVersion,
        computedAt: asOf,
      });

      signals.forEach((signal, position) => {
        signalRows.push({
          id: `sig_${transaction.id.slice(4)}_${position}`,
          transactionId: transaction.id,
          ruleId: signal.ruleId,
          normalizedSeverity: signal.normalizedSeverity,
          weight: weightOf(signal.ruleId),
          observedValue: signal.observedValue,
          threshold: signal.threshold,
          baseline: signal.baseline,
          label: signal.label,
          groupKey: signal.groupKey ?? null,
          evidenceRefs: signal.evidenceRefs,
          createdAt: asOf,
        });
      });
    }
  }

  await db.signal.deleteMany();
  await db.riskScore.deleteMany();
  await writeInBatches(scoreRows, (batch) => db.riskScore.createMany({ data: batch }));
  await writeInBatches(signalRows, (batch) => db.signal.createMany({ data: batch }));

  await persistBaselines(index, asOf);
  await persistCustomerScores(index, scoreRows, asOf, ruleSetVersion);

  const durationMs = Math.round(performance.now() - startedAt);
  logger.info('scoring run complete', {
    transactions: scoreRows.length,
    signals: signalRows.length,
    durationMs,
    ruleSetVersion,
  });

  return {
    asOf,
    ruleSetVersion,
    transactionsScored: scoreRows.length,
    signalsWritten: signalRows.length,
    scoredWithSignals: new Set(signalRows.map((row) => row.transactionId)).size,
    durationMs,
  };
}

export async function loadWorldIndex(): Promise<WorldIndex> {
  const [customers, devices, methods, transactions, disputes] = await Promise.all([
    db.customer.findMany({
      select: {
        id: true,
        createdAt: true,
        country: true,
        city: true,
        segment: true,
        tenureDays: true,
      },
    }),
    db.device.findMany({ select: { id: true, firstSeenAt: true, lastSeenAt: true } }),
    db.paymentMethod.findMany({
      select: { id: true, customerId: true, type: true, fingerprint: true, binCountry: true },
    }),
    db.transaction.findMany({
      select: {
        id: true,
        customerId: true,
        deviceId: true,
        paymentMethodId: true,
        amountPaise: true,
        status: true,
        createdAt: true,
        ipSubnet: true,
        geoCountry: true,
        geoCity: true,
        lat: true,
        lon: true,
        attemptNumber: true,
        merchantCategory: true,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    db.dispute.findMany({
      select: {
        id: true,
        transactionId: true,
        amountPaise: true,
        reasonCode: true,
        openedAt: true,
      },
    }),
  ]);

  const transactionsByCustomer = new Map<string, TxnInput[]>();
  const transactionsByDevice = new Map<string, TxnInput[]>();
  const methodFirstUsedAt = new Map<string, Date>();
  const binCountryExposure = new Map<string, number>();
  const geoCityExposure = new Map<string, number>();
  const deviceExposure = new Map<string, number>();

  const methodsById = new Map(methods.map((method) => [method.id, method]));
  const transactionsById = new Map<string, TxnInput>();

  for (const transaction of transactions) {
    transactionsById.set(transaction.id, transaction);
    push(transactionsByCustomer, transaction.customerId, transaction);
    if (transaction.deviceId) push(transactionsByDevice, transaction.deviceId, transaction);

    const key = methodUsageKey(transaction.customerId, transaction.paymentMethodId);
    const seen = methodFirstUsedAt.get(key);
    if (!seen || transaction.createdAt < seen) methodFirstUsedAt.set(key, transaction.createdAt);

    const binCountry = methodsById.get(transaction.paymentMethodId)?.binCountry;
    if (binCountry)
      binCountryExposure.set(binCountry, (binCountryExposure.get(binCountry) ?? 0) + 1);
    geoCityExposure.set(transaction.geoCity, (geoCityExposure.get(transaction.geoCity) ?? 0) + 1);
    if (transaction.deviceId) {
      deviceExposure.set(transaction.deviceId, (deviceExposure.get(transaction.deviceId) ?? 0) + 1);
    }
  }

  const disputesByCustomer = new Map<string, DisputeInput[]>();
  const cohortSources: CohortSource[] = [];
  for (const dispute of disputes) {
    const transaction = transactionsById.get(dispute.transactionId);
    if (!transaction) continue;
    push(disputesByCustomer, transaction.customerId, dispute);
    cohortSources.push({
      disputeId: dispute.id,
      openedAt: dispute.openedAt,
      binCountry: methodsById.get(transaction.paymentMethodId)?.binCountry ?? null,
      geoCity: transaction.geoCity,
      deviceId: transaction.deviceId,
    });
  }

  return {
    customers: new Map(customers.map((customer) => [customer.id, customer])),
    devices: new Map(devices.map((device) => [device.id, device])),
    paymentMethods: methodsById,
    transactionsByCustomer,
    transactionsByDevice,
    disputesByCustomer,
    methodFirstUsedAt,
    clusters: await loadClusters(),
    portfolioBaselines: buildPortfolioBaselines(transactions),
    cohortIndex: buildCohortIndex(cohortSources, {
      binCountry: binCountryExposure,
      geoCity: geoCityExposure,
      device: deviceExposure,
      totalTransactions: transactions.length,
    }),
  };
}

async function persistBaselines(index: WorldIndex, computedAt: Date): Promise<void> {
  await db.baseline.deleteMany();

  const rows = [
    baselineRow('PORTFOLIO', 'ALL', index.portfolioBaselines.amount, computedAt),
    baselineRow('PORTFOLIO', 'ALL', index.portfolioBaselines.dailyCount, computedAt),
    baselineRow('PORTFOLIO', 'ALL', index.portfolioBaselines.failureRate, computedAt),
  ];

  for (const [customerId, history] of index.transactionsByCustomer) {
    const asOf = history.at(-1)?.createdAt;
    if (!asOf) continue;
    const baselines = buildCustomerBaselines(history, asOf);
    for (const baseline of [baselines.amount, baselines.dailyCount, baselines.failureRate]) {
      if (baseline) rows.push(baselineRow('CUSTOMER', customerId, baseline, computedAt));
    }
  }

  await writeInBatches(rows, (batch) =>
    db.baseline.createMany({ data: batch, skipDuplicates: true }),
  );
}

function baselineRow(
  scope: 'CUSTOMER' | 'PORTFOLIO',
  scopeId: string,
  baseline: {
    metric: string;
    mean: number;
    stdDev: number;
    p90: number;
    p95: number;
    sampleSize: number;
    windowDays: number;
  },
  computedAt: Date,
) {
  return {
    id: `bsl_${scope}_${scopeId}_${baseline.metric}_${baseline.windowDays}`,
    scope,
    scopeId,
    metric: baseline.metric,
    mean: baseline.mean,
    stdDev: baseline.stdDev,
    p90: baseline.p90,
    p95: baseline.p95,
    sampleSize: baseline.sampleSize,
    windowDays: baseline.windowDays,
    computedAt,
  };
}

async function persistCustomerScores(
  index: WorldIndex,
  scoreRows: ReadonlyArray<{ transactionId: string; score: number }>,
  computedAt: Date,
  ruleSetVersion: string,
): Promise<void> {
  const scoreByTransaction = new Map(scoreRows.map((row) => [row.transactionId, row.score]));

  const rows = [...index.transactionsByCustomer].map(([customerId, history]) => {
    const customer = index.customers.get(customerId);
    const scores = history
      .map((transaction) => scoreByTransaction.get(transaction.id))
      .filter((score): score is number => typeof score === 'number');

    const failures = history.filter((transaction) => transaction.status === 'FAILED').length;
    const disputes = index.disputesByCustomer.get(customerId)?.length ?? 0;
    const sharingDegree = Math.max(
      1,
      ...history.map((transaction) =>
        transaction.deviceId
          ? new Set(
              (index.transactionsByDevice.get(transaction.deviceId) ?? []).map((t) => t.customerId),
            ).size
          : 1,
      ),
    );

    const score = customerScore({
      transactionScores: scores,
      chargebackRatio: history.length > 0 ? disputes / history.length : 0,
      failureRatio: history.length > 0 ? failures / history.length : 0,
      maxDeviceSharingDegree: sharingDegree,
      tenureDays: customer?.tenureDays ?? 0,
    });

    return {
      id: `crs_${customerId.slice(5)}`,
      customerId,
      score,
      band: toBand(score),
      confidence: scores.length >= 5 ? 0.8 : 0.5,
      ruleSetVersion,
      computedAt,
    };
  });

  await db.customerRiskScore.deleteMany();
  await writeInBatches(rows, (batch) => db.customerRiskScore.createMany({ data: batch }));
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const bucket = map.get(key);
  if (bucket) bucket.push(value);
  else map.set(key, [value]);
}

function newestTimestamp(transactions: readonly TxnInput[]): Date {
  return transactions.reduce<Date>(
    (latest, transaction) => (transaction.createdAt > latest ? transaction.createdAt : latest),
    new Date(0),
  );
}

async function writeInBatches<T>(
  rows: T[],
  insert: (batch: T[]) => Promise<unknown>,
): Promise<void> {
  for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
    await insert(rows.slice(offset, offset + BATCH_SIZE));
  }
}
