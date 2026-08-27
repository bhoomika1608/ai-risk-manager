import 'server-only';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { requireRole } from '@/server/auth/guard';
import { distinctStrings } from '@/lib/refs';
import { MS_PER_DAY } from '@/domain/stats/windows';
import type { RiskBand } from '@/types';
import type {
  AnomalyFeedItem,
  AnomalyTypeCount,
  BandCount,
  GeoConcentrationRow,
  TrendPoint,
  TrendsView,
} from '@/types/trends';

/**
 * Trends and the anomaly feed (PRD §6.10, Design.md §6).
 *
 * Every series is aggregated here, in SQL, from tables the scoring pass already
 * materialised. Nothing is sent to a chart for it to add up: a number a client computed
 * cannot be reconciled against the database, and "the chart disagrees with the table" is
 * the fastest way to lose an operator's trust.
 */

const WINDOW_DAYS = 30;
const BANDS: RiskBand[] = ['LOW', 'ELEVATED', 'HIGH', 'CRITICAL'];
const GEO_ROWS = 8;

export async function getTrends(windowDays = WINDOW_DAYS): Promise<TrendsView> {
  await requireRole('VIEWER');

  // Anchored to the dataset's newest day rather than the wall clock, so a seeded demo
  // does not slowly empty out as it ages (NFR-6).
  const newest = await db.transaction.findFirst({
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  const end = newest?.createdAt ?? new Date();
  const start = new Date(end.getTime() - windowDays * MS_PER_DAY);

  const [metrics, anomalies, scores, geography] = await Promise.all([
    db.portfolioMetric.findMany({
      where: { windowStart: { gte: start } },
      orderBy: { windowStart: 'asc' },
      select: {
        windowStart: true,
        compositeScore: true,
        band: true,
        exposurePaise: true,
        metrics: true,
      },
    }),
    db.anomaly.groupBy({
      by: ['type', 'classification'],
      where: { windowStart: { gte: start } },
      _count: true,
    }),
    db.riskScore.groupBy({ by: ['band'], _count: true }),
    geoConcentration(start),
  ]);

  return {
    windowDays,
    series: metrics.map(toTrendPoint),
    anomaliesByType: toAnomalyCounts(anomalies),
    distribution: toDistribution(scores),
    geography,
  };
}

function toTrendPoint(row: {
  windowStart: Date;
  compositeScore: number;
  band: string;
  exposurePaise: bigint;
  metrics: Prisma.JsonValue;
}): TrendPoint {
  const metrics = (row.metrics ?? {}) as Record<string, unknown>;
  const count = (key: string): number => {
    const value = metrics[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  };

  return {
    date: row.windowStart.toISOString(),
    compositeScore: row.compositeScore,
    band: row.band as RiskBand,
    exposurePaise: row.exposurePaise.toString(),
    transactions: count('transactions'),
    disputes: count('disputes'),
    failures: count('failures'),
    anomalies: count('anomalies'),
  };
}

function toAnomalyCounts(
  rows: Array<{ type: string; classification: string; _count: number }>,
): AnomalyTypeCount[] {
  const byType = new Map<string, AnomalyTypeCount>();

  for (const row of rows) {
    const entry = byType.get(row.type) ?? {
      type: row.type,
      total: 0,
      critical: 0,
      highRisk: 0,
      suspicious: 0,
    };

    entry.total += row._count;
    if (row.classification === 'CRITICAL') entry.critical += row._count;
    if (row.classification === 'HIGH_RISK') entry.highRisk += row._count;
    if (row.classification === 'SUSPICIOUS') entry.suspicious += row._count;
    byType.set(row.type, entry);
  }

  return [...byType.values()].sort((a, b) => b.total - a.total || a.type.localeCompare(b.type));
}

function toDistribution(rows: Array<{ band: string; _count: number }>): BandCount[] {
  const byBand = new Map(rows.map((row) => [row.band, row._count]));
  // Every band is present even at zero, so the histogram's shape is comparable run to run.
  return BANDS.map((band) => ({ band, customers: byBand.get(band) ?? 0 }));
}

/**
 * Where the risk is, by city.
 *
 * A ranked bar rather than a map, by explicit design decision (Design.md §6): at this data
 * scale a map looks impressive and says less. The share matters more than the count — a
 * city with 40 high-risk payments out of 4,000 is not the story.
 */
async function geoConcentration(start: Date): Promise<GeoConcentrationRow[]> {
  const rows = await db.$queryRaw<Array<{ city: string; transactions: bigint; high_risk: bigint }>>`
    SELECT t."geoCity" AS city,
           COUNT(*) AS transactions,
           COUNT(*) FILTER (WHERE r."score" >= 60) AS high_risk
      FROM "Transaction" t
      LEFT JOIN "RiskScore" r ON r."transactionId" = t."id"
     WHERE t."createdAt" >= ${start}
     GROUP BY t."geoCity"
     ORDER BY high_risk DESC, transactions DESC
     LIMIT ${GEO_ROWS}
  `;

  return rows.map((row) => {
    const transactions = Number(row.transactions);
    const highRisk = Number(row.high_risk);
    return {
      city: row.city,
      transactions,
      highRisk,
      highRiskShare: transactions === 0 ? 0 : highRisk / transactions,
    };
  });
}

export interface AnomalyFeedOptions {
  classification?: 'SUSPICIOUS' | 'HIGH_RISK' | 'CRITICAL';
  type?: string;
  limit?: number;
}

export async function listAnomalies(options: AnomalyFeedOptions = {}): Promise<AnomalyFeedItem[]> {
  await requireRole('VIEWER');

  const rows = await db.anomaly.findMany({
    where: {
      ...(options.classification ? { classification: options.classification } : {}),
      ...(options.type ? { type: options.type } : {}),
    },
    orderBy: [{ windowStart: 'desc' }, { deviation: 'desc' }, { id: 'asc' }],
    take: Math.min(Math.max(1, options.limit ?? 100), 200),
  });

  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    classification: row.classification,
    windowStart: row.windowStart.toISOString(),
    windowEnd: row.windowEnd.toISOString(),
    observedValue: row.observedValue,
    baseline: row.baseline,
    deviation: row.deviation,
    scope: row.scope,
    entityType: row.entityType,
    entityId: row.entityId,
    evidenceRefs: distinctStrings(row.evidenceRefs),
    createdAt: row.createdAt.toISOString(),
  }));
}
