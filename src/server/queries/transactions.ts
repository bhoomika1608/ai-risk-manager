import 'server-only';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { distinctStrings } from '@/lib/refs';
import { requireRole } from '@/server/auth/guard';
import { RULES } from '@/domain/risk-engine/registry';
import { rawScore } from '@/domain/risk-engine/score';
import type { Page } from '@/types';
import type {
  SignalDetail,
  SortDirection,
  TransactionDetail,
  TransactionFilters,
  TransactionListItem,
  TransactionSortField,
} from '@/types/transactions';

/**
 * Read loaders for the transaction surfaces.
 *
 * Filtering, sorting and pagination all happen in Postgres — the client never receives
 * more rows than it displays. Scores and signals are read as stored: `aggregate()` is the
 * only implementation of the formula and this layer must never recompute it (Rules.md §8.5).
 */

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

const RULE_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

export interface TransactionListOptions {
  filters?: TransactionFilters;
  sort?: { field: TransactionSortField; direction: SortDirection };
  offset?: number;
  limit?: number;
}

function buildWhere(filters: TransactionFilters = {}): Prisma.TransactionWhereInput {
  const where: Prisma.TransactionWhereInput = {};

  if (filters.status) where.status = filters.status;
  if (filters.merchantCategory) where.merchantCategory = filters.merchantCategory;

  if (filters.from || filters.to) {
    where.createdAt = {
      ...(filters.from ? { gte: filters.from } : {}),
      ...(filters.to ? { lte: filters.to } : {}),
    };
  }

  if (filters.band || typeof filters.minScore === 'number') {
    where.riskScore = {
      ...(filters.band ? { band: filters.band } : {}),
      ...(typeof filters.minScore === 'number' ? { score: { gte: filters.minScore } } : {}),
    };
  }

  // Identifier search only. A free-text search over customer data would be a privacy
  // surface with no operational benefit — analysts search by id.
  const query = filters.query?.trim();
  if (query) {
    where.OR = [
      { id: { startsWith: query } },
      { customerId: { startsWith: query } },
      { deviceId: { startsWith: query } },
    ];
  }

  return where;
}

function buildOrderBy(
  sort: TransactionListOptions['sort'],
): Prisma.TransactionOrderByWithRelationInput[] {
  const direction = sort?.direction ?? 'desc';

  switch (sort?.field) {
    case 'amount':
      return [{ amountPaise: direction }, { id: 'asc' }];
    case 'score':
      // Transactions with no score sort last on a descending sort.
      return [{ riskScore: { score: direction } }, { id: 'asc' }];
    case 'createdAt':
    default:
      return [{ createdAt: direction }, { id: 'asc' }];
  }
}

export async function listTransactions(
  options: TransactionListOptions = {},
): Promise<Page<TransactionListItem>> {
  await requireRole('VIEWER');

  const limit = Math.min(Math.max(1, options.limit ?? DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);
  const offset = Math.max(0, options.offset ?? 0);
  const where = buildWhere(options.filters);

  const [rows, total] = await Promise.all([
    db.transaction.findMany({
      where,
      orderBy: buildOrderBy(options.sort),
      skip: offset,
      take: limit,
      select: {
        id: true,
        createdAt: true,
        customerId: true,
        deviceId: true,
        amountPaise: true,
        status: true,
        geoCity: true,
        geoCountry: true,
        merchantCategory: true,
        paymentMethod: { select: { type: true } },
        riskScore: { select: { score: true, band: true } },
        _count: { select: { signals: true } },
      },
    }),
    db.transaction.count({ where }),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      customerId: row.customerId,
      deviceId: row.deviceId,
      amountPaise: row.amountPaise.toString(),
      status: row.status,
      geoCity: row.geoCity,
      geoCountry: row.geoCountry,
      merchantCategory: row.merchantCategory,
      paymentMethodType: row.paymentMethod.type,
      score: row.riskScore?.score ?? null,
      band: row.riskScore?.band ?? null,
      signalCount: row._count.signals,
    })),
    total,
    offset,
    limit,
  };
}

export async function getTransactionDetail(id: string): Promise<TransactionDetail | null> {
  await requireRole('VIEWER');

  const row = await db.transaction.findUnique({
    where: { id },
    select: {
      id: true,
      createdAt: true,
      amountPaise: true,
      currency: true,
      status: true,
      attemptNumber: true,
      merchantCategory: true,
      geoCity: true,
      geoCountry: true,
      ipSubnet: true,
      customerId: true,
      customer: {
        select: {
          id: true,
          emailMasked: true,
          city: true,
          country: true,
          segment: true,
          tenureDays: true,
          _count: { select: { transactions: true } },
        },
      },
      device: { select: { id: true, type: true, os: true, browser: true, firstSeenAt: true } },
      paymentMethod: {
        select: { id: true, type: true, last4: true, binCountry: true, issuer: true },
      },
      riskScore: {
        select: {
          score: true,
          band: true,
          confidence: true,
          ruleSetVersion: true,
          computedAt: true,
        },
      },
      signals: {
        select: {
          id: true,
          ruleId: true,
          normalizedSeverity: true,
          weight: true,
          observedValue: true,
          threshold: true,
          baseline: true,
          label: true,
          evidenceRefs: true,
        },
      },
      disputes: { select: { id: true, reasonCode: true, status: true, openedAt: true } },
    },
  });

  if (!row) return null;

  const disputeCount = await db.dispute.count({
    where: { transaction: { customerId: row.customerId } },
  });

  const signals: SignalDetail[] = row.signals
    .map((signal) => {
      const rule = RULE_BY_ID.get(signal.ruleId);
      return {
        id: signal.id,
        ruleId: signal.ruleId,
        ruleName: rule?.name ?? signal.ruleId,
        ruleDescription: rule?.description ?? '',
        category: rule?.category ?? 'BEHAVIOURAL',
        severity: rule?.severity ?? 'MEDIUM',
        normalizedSeverity: signal.normalizedSeverity,
        weight: signal.weight,
        contribution: signal.weight * signal.normalizedSeverity,
        observedValue: signal.observedValue,
        threshold: signal.threshold,
        baseline: signal.baseline,
        label: signal.label,
        evidenceRefs: distinctStrings(signal.evidenceRefs),
      };
    })
    .sort((a, b) => b.contribution - a.contribution);

  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    amountPaise: row.amountPaise.toString(),
    currency: row.currency,
    status: row.status,
    attemptNumber: row.attemptNumber,
    merchantCategory: row.merchantCategory,
    geoCity: row.geoCity,
    geoCountry: row.geoCountry,
    ipSubnet: row.ipSubnet,
    customer: {
      id: row.customer.id,
      emailMasked: row.customer.emailMasked,
      city: row.customer.city,
      country: row.customer.country,
      segment: row.customer.segment,
      tenureDays: row.customer.tenureDays,
      transactionCount: row.customer._count.transactions,
      disputeCount,
    },
    device: row.device
      ? { ...row.device, firstSeenAt: row.device.firstSeenAt.toISOString() }
      : null,
    paymentMethod: row.paymentMethod,
    risk: row.riskScore
      ? {
          score: row.riskScore.score,
          band: row.riskScore.band,
          confidence: row.riskScore.confidence,
          ruleSetVersion: row.riskScore.ruleSetVersion,
          computedAt: row.riskScore.computedAt.toISOString(),
          // Shown so an operator can see the input to the published curve, not just its
          // output. Uses the stored weights, so it reconciles with the stored score.
          rawScore: rawScore(
            signals.map((signal) => ({
              ruleId: signal.ruleId,
              normalizedSeverity: signal.normalizedSeverity,
              observedValue: signal.observedValue,
              threshold: signal.threshold,
              baseline: signal.baseline,
              label: signal.label,
              evidenceRefs: signal.evidenceRefs,
            })),
            (ruleId) => signals.find((signal) => signal.ruleId === ruleId)?.weight ?? 0,
          ),
        }
      : null,
    signals,
    disputes: row.disputes.map((dispute) => ({
      ...dispute,
      openedAt: dispute.openedAt.toISOString(),
    })),
  };
}

export async function listMerchantCategories(): Promise<string[]> {
  await requireRole('VIEWER');
  const rows = await db.transaction.findMany({
    distinct: ['merchantCategory'],
    select: { merchantCategory: true },
    orderBy: { merchantCategory: 'asc' },
  });
  return rows.map((row) => row.merchantCategory);
}
