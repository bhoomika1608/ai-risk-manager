import 'server-only';
import { db } from '@/lib/db';
import { logger } from '@/lib/logger';
import {
  detectApprovalRateDrift,
  detectChargebackStep,
  detectGeoMixShift,
  detectNewDeviceBurst,
  detectVolumeValueSpikes,
  type AnomalyFinding,
  type BucketAggregate,
} from '@/domain/anomaly';
import { MS_PER_DAY, MS_PER_HOUR, startOfUtcDay, startOfUtcHour } from '@/domain/stats/windows';

/**
 * Anomaly detection (Architecture.md §5).
 *
 * Operates on aggregates rather than single payments, which is how it catches the things
 * transaction rules structurally cannot — an acquirer failing for six hours looks
 * unremarkable one payment at a time.
 */

export interface AnomalyRunResult {
  anomalies: number;
  byType: Record<string, number>;
  durationMs: number;
}

export async function runAnomalyDetection(): Promise<AnomalyRunResult> {
  const startedAt = performance.now();

  const [transactions, devices, disputes] = await Promise.all([
    db.transaction.findMany({
      select: {
        id: true,
        createdAt: true,
        status: true,
        amountPaise: true,
        merchantCategory: true,
        geoCity: true,
      },
      orderBy: { createdAt: 'asc' },
    }),
    db.device.findMany({ select: { id: true, firstSeenAt: true } }),
    db.dispute.findMany({ select: { id: true, openedAt: true } }),
  ]);

  const findings: AnomalyFinding[] = [];

  /*
   * Bucket size is chosen per detector rather than uniformly.
   *
   * Hourly volume is dominated by the daily rhythm — every evening peak reads as a spike
   * against the preceding small hours — so volume, device and dispute series are daily,
   * where the seasonality has averaged out. Failure rate is the exception: an acquirer
   * fault lasts hours and would be diluted to nothing in a daily bucket, so it runs
   * hourly and per category, which is the only resolution at which it is visible.
   */
  const daily = aggregateDaily(transactions, devices, disputes);
  findings.push(...detectVolumeValueSpikes(daily, { minHistory: 28 }));
  findings.push(
    ...detectApprovalRateDrift(daily, {
      minHistory: 14,
      minAttempts: 100,
      minBaselineAttempts: 500,
    }),
  );
  findings.push(...detectGeoMixShift(daily, { historyBuckets: 14 }));
  findings.push(...detectNewDeviceBurst(daily));
  findings.push(...detectChargebackStep(daily));

  const categories = [...new Set(transactions.map((t) => t.merchantCategory))].sort();
  for (const category of categories) {
    const scoped = transactions.filter((t) => t.merchantCategory === category);
    if (scoped.length < 200) continue;

    findings.push(
      ...detectApprovalRateDrift(aggregateHourly(scoped, [], category), {
        minHistory: 24,
        minAttempts: 15,
        minBaselineAttempts: 25,
      }),
    );
    findings.push(
      ...detectVolumeValueSpikes(aggregateDaily(scoped, [], [], category), { minHistory: 28 }),
    );
  }

  await db.anomaly.deleteMany();
  await db.anomaly.createMany({
    data: findings.map((finding, position) => ({
      id: `anm_${position.toString(16).padStart(6, '0')}`,
      type: finding.type,
      classification: finding.classification,
      windowStart: finding.windowStart,
      windowEnd: finding.windowEnd,
      observedValue: finding.observedValue,
      baseline: finding.baseline,
      deviation: finding.deviation,
      scope: finding.scope,
      entityType: null,
      entityId: null,
      evidenceRefs: finding.evidenceRefs,
      createdAt: finding.windowEnd,
    })),
  });

  const byType: Record<string, number> = {};
  for (const finding of findings) byType[finding.type] = (byType[finding.type] ?? 0) + 1;

  const durationMs = Math.round(performance.now() - startedAt);
  logger.info('anomaly detection complete', { anomalies: findings.length, durationMs });

  return { anomalies: findings.length, byType, durationMs };
}

interface TransactionRow {
  id: string;
  createdAt: Date;
  status: string;
  amountPaise: bigint;
  merchantCategory: string;
  geoCity: string;
}

function aggregateHourly(
  transactions: readonly TransactionRow[],
  devices: ReadonlyArray<{ firstSeenAt: Date }>,
  scope?: string,
): BucketAggregate[] {
  return aggregate(transactions, devices, [], startOfUtcHour, MS_PER_HOUR, scope);
}

function aggregateDaily(
  transactions: readonly TransactionRow[],
  devices: ReadonlyArray<{ firstSeenAt: Date }>,
  disputes: ReadonlyArray<{ openedAt: Date }>,
  scope?: string,
): BucketAggregate[] {
  return aggregate(transactions, devices, disputes, startOfUtcDay, MS_PER_DAY, scope);
}

/**
 * Builds a dense, gap-free series. Missing buckets matter: an hour with no payments is
 * information, and omitting it would let a quiet night flatter the baseline.
 */
function aggregate(
  transactions: readonly TransactionRow[],
  devices: ReadonlyArray<{ firstSeenAt: Date }>,
  disputes: ReadonlyArray<{ openedAt: Date }>,
  bucketStart: (value: Date) => Date,
  bucketMs: number,
  scope?: string,
): BucketAggregate[] {
  if (transactions.length === 0) return [];

  const first = transactions[0];
  const last = transactions[transactions.length - 1];
  if (!first || !last) return [];

  const startMs = bucketStart(first.createdAt).getTime();
  const endMs = bucketStart(last.createdAt).getTime();

  const buckets = new Map<number, BucketAggregate>();
  for (let key = startMs; key <= endMs; key += bucketMs) {
    buckets.set(key, {
      bucketStart: new Date(key),
      bucketEnd: new Date(key + bucketMs),
      count: 0,
      valuePaise: 0n,
      failed: 0,
      captured: 0,
      disputes: 0,
      newDevices: 0,
      cities: [],
      ...(scope ? { scope } : {}),
    });
  }

  for (const transaction of transactions) {
    const bucket = buckets.get(bucketStart(transaction.createdAt).getTime());
    if (!bucket) continue;
    bucket.count += 1;
    bucket.valuePaise += transaction.amountPaise;
    if (transaction.status === 'FAILED') bucket.failed += 1;
    if (transaction.status === 'CAPTURED') bucket.captured += 1;
    bucket.cities.push(transaction.geoCity);
  }

  for (const device of devices) {
    const bucket = buckets.get(bucketStart(device.firstSeenAt).getTime());
    if (bucket) bucket.newDevices += 1;
  }

  for (const dispute of disputes) {
    const bucket = buckets.get(bucketStart(dispute.openedAt).getTime());
    if (bucket) bucket.disputes += 1;
  }

  return [...buckets.values()].sort((a, b) => a.bucketStart.getTime() - b.bucketStart.getTime());
}
