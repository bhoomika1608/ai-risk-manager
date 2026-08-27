import 'server-only';
import { db } from '@/lib/db';
import { requireRole } from '@/server/auth/guard';
import { expandEntity } from '@/server/services/graph.service';
import { MS_PER_DAY, startOfUtcDay } from '@/domain/stats/windows';
import { percentile } from '@/domain/stats';
import type { Page } from '@/types';
import type { CustomerListItem, CustomerProfile, SpendBucket } from '@/types/customers';

/**
 * Customer read loaders (PRD §6.4).
 *
 * Every figure is derived from persisted rows — transactions, stored scores, disputes and
 * materialised entity links. Nothing is recomputed by the risk engine here (Rules.md §8.5).
 */

export const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;
const RECENT_LIMIT = 25;
const TREND_DAYS = 30;

export interface CustomerListOptions {
  query?: string;
  band?: string;
  offset?: number;
  limit?: number;
}

export async function listCustomers(
  options: CustomerListOptions = {},
): Promise<Page<CustomerListItem>> {
  await requireRole('VIEWER');

  const limit = Math.min(Math.max(1, options.limit ?? DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);
  const offset = Math.max(0, options.offset ?? 0);

  const query = options.query?.trim();
  // Identifier search only: a free-text search over customer data would be a privacy
  // surface with no operational benefit.
  const where = query ? { id: { startsWith: query } } : {};

  const [rows, total] = await Promise.all([
    db.customer.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: offset,
      take: limit,
      select: {
        id: true,
        emailMasked: true,
        city: true,
        country: true,
        segment: true,
        tenureDays: true,
        _count: { select: { transactions: true } },
        riskScores: {
          orderBy: { computedAt: 'desc' },
          take: 1,
          select: { score: true, band: true },
        },
      },
    }),
    db.customer.count({ where }),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      emailMasked: row.emailMasked,
      city: row.city,
      country: row.country,
      segment: row.segment,
      tenureDays: row.tenureDays,
      transactionCount: row._count.transactions,
      score: row.riskScores[0]?.score ?? null,
      band: row.riskScores[0]?.band ?? null,
    })),
    total,
    offset,
    limit,
  };
}

export async function getCustomerProfile(id: string): Promise<CustomerProfile | null> {
  await requireRole('VIEWER');

  const customer = await db.customer.findUnique({
    where: { id },
    select: {
      id: true,
      emailMasked: true,
      city: true,
      country: true,
      segment: true,
      tenureDays: true,
      createdAt: true,
      riskScores: {
        orderBy: { computedAt: 'desc' },
        take: 1,
        select: { score: true, band: true, confidence: true, computedAt: true },
      },
    },
  });
  if (!customer) return null;

  const [transactions, disputeCount, refundCount, alerts, graph] = await Promise.all([
    db.transaction.findMany({
      where: { customerId: id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        createdAt: true,
        amountPaise: true,
        status: true,
        geoCity: true,
        geoCountry: true,
        deviceId: true,
        merchantCategory: true,
        riskScore: { select: { score: true, band: true } },
      },
    }),
    db.dispute.count({ where: { transaction: { customerId: id } } }),
    db.refund.count({ where: { transaction: { customerId: id } } }),
    db.alert.findMany({
      where: { entityId: id, status: { in: ['OPEN', 'ACKNOWLEDGED', 'ESCALATED'] } },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, title: true, severity: true, status: true },
    }),
    expandEntity(id, { depth: 2 }),
  ]);

  const latest = transactions[0]?.createdAt ?? null;
  const windowStart = latest ? new Date(latest.getTime() - TREND_DAYS * MS_PER_DAY) : null;
  const recent = windowStart
    ? transactions.filter((transaction) => transaction.createdAt >= windowStart)
    : [];

  const deviceIds = [
    ...new Set(
      transactions
        .map((transaction) => transaction.deviceId)
        .filter((value): value is string => Boolean(value)),
    ),
  ];

  const [devices, deviceUsage] = await Promise.all([
    db.device.findMany({
      where: { id: { in: deviceIds } },
      select: { id: true, type: true, os: true, firstSeenAt: true },
    }),
    Promise.all(
      deviceIds.map(async (deviceId) => ({
        deviceId,
        sharedWith: (
          await db.transaction.findMany({
            where: { deviceId },
            distinct: ['customerId'],
            select: { customerId: true },
          })
        ).length,
      })),
    ),
  ]);

  const sharedByDevice = new Map(deviceUsage.map((entry) => [entry.deviceId, entry.sharedWith]));
  const countByDevice = countBy(
    transactions
      .map((transaction) => transaction.deviceId)
      .filter((value): value is string => Boolean(value)),
  );

  const totalPaise = transactions.reduce((sum, transaction) => sum + transaction.amountPaise, 0n);
  const recentTotal = recent.reduce((sum, transaction) => sum + transaction.amountPaise, 0n);

  return {
    id: customer.id,
    emailMasked: customer.emailMasked,
    city: customer.city,
    country: customer.country,
    segment: customer.segment,
    tenureDays: customer.tenureDays,
    createdAt: customer.createdAt.toISOString(),
    risk: customer.riskScores[0]
      ? {
          score: customer.riskScores[0].score,
          band: customer.riskScores[0].band,
          confidence: customer.riskScores[0].confidence,
          computedAt: customer.riskScores[0].computedAt.toISOString(),
        }
      : null,
    lifetime: {
      transactionCount: transactions.length,
      totalPaise: totalPaise.toString(),
      failedCount: transactions.filter((transaction) => transaction.status === 'FAILED').length,
      disputeCount,
      refundCount,
      firstSeen: transactions.at(-1)?.createdAt.toISOString() ?? null,
      lastSeen: transactions[0]?.createdAt.toISOString() ?? null,
    },
    last30Days: {
      transactionCount: recent.length,
      totalPaise: recentTotal.toString(),
      failedCount: recent.filter((transaction) => transaction.status === 'FAILED').length,
      averagePaise: recent.length > 0 ? (recentTotal / BigInt(recent.length)).toString() : '0',
    },
    spendDistribution: buildSpendDistribution(
      transactions.map((transaction) => Number(transaction.amountPaise)),
    ),
    knownGeos: [...countBy(transactions.map((t) => `${t.geoCity}|${t.geoCountry}`)).entries()]
      .map(([key, count]) => {
        const [city = '', country = ''] = key.split('|');
        return { city, country, count };
      })
      .sort((a, b) => b.count - a.count || (a.city < b.city ? -1 : 1)),
    knownDevices: devices
      .map((device) => ({
        id: device.id,
        type: device.type,
        os: device.os,
        firstSeenAt: device.firstSeenAt.toISOString(),
        count: countByDevice.get(device.id) ?? 0,
        sharedWith: sharedByDevice.get(device.id) ?? 1,
      }))
      .sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1)),
    scoreTrend: buildScoreTrend(recent),
    linkedCustomers: graph
      .filter((node) => node.id !== id)
      .map((node) => ({
        id: node.id,
        linkType: node.linkType,
        viaId: node.viaId,
        depth: node.depth,
      })),
    recentTransactions: transactions.slice(0, RECENT_LIMIT).map((transaction) => ({
      id: transaction.id,
      createdAt: transaction.createdAt.toISOString(),
      amountPaise: transaction.amountPaise.toString(),
      status: transaction.status,
      geoCity: transaction.geoCity,
      merchantCategory: transaction.merchantCategory,
      score: transaction.riskScore?.score ?? null,
      band: transaction.riskScore?.band ?? null,
    })),
    openAlerts: alerts,
  };
}

/**
 * Spend shape, bucketed at the customer's own quartiles rather than fixed rupee bands —
 * ₹500 means something different to a grocery shopper than to a travel booker.
 */
function buildSpendDistribution(amounts: number[]): SpendBucket[] {
  if (amounts.length === 0) return [];

  const cuts = [percentile(amounts, 0.25), percentile(amounts, 0.5), percentile(amounts, 0.75)];
  const labels = ['Lowest quarter', 'Lower middle', 'Upper middle', 'Highest quarter'];
  const counts = [0, 0, 0, 0];

  for (const amount of amounts) {
    const index =
      amount <= (cuts[0] ?? 0)
        ? 0
        : amount <= (cuts[1] ?? 0)
          ? 1
          : amount <= (cuts[2] ?? 0)
            ? 2
            : 3;
    counts[index] = (counts[index] ?? 0) + 1;
  }

  return labels.map((label, index) => ({
    label,
    count: counts[index] ?? 0,
    share: (counts[index] ?? 0) / amounts.length,
  }));
}

/** Daily peak score over the window: the worst payment a day contained. */
function buildScoreTrend(
  transactions: Array<{ createdAt: Date; riskScore: { score: number } | null }>,
): Array<{ day: string; score: number; transactions: number }> {
  const byDay = new Map<number, { score: number; count: number }>();

  for (const transaction of transactions) {
    const day = startOfUtcDay(transaction.createdAt).getTime();
    const entry = byDay.get(day) ?? { score: 0, count: 0 };
    entry.count += 1;
    entry.score = Math.max(entry.score, transaction.riskScore?.score ?? 0);
    byDay.set(day, entry);
  }

  return [...byDay.entries()]
    .sort(([a], [b]) => a - b)
    .map(([day, entry]) => ({
      day: new Date(day).toISOString().slice(0, 10),
      score: entry.score,
      transactions: entry.count,
    }));
}

function countBy(values: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}
