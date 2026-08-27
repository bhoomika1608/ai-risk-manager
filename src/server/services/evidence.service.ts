import 'server-only';
import { createHash } from 'node:crypto';
import { db } from '@/lib/db';
import { formatPaise } from '@/lib/money';
import { formatDelta, formatPercent, humaniseEnum } from '@/lib/format';
import { MS_PER_DAY } from '@/domain/stats/windows';
import { RULES } from '@/domain/risk-engine/registry';
import { clamp } from '@/domain/stats';
import { expandForSubject } from './graph.service';
import type {
  EvidencePack,
  EvidenceScopeType,
  MetricValue,
  SignalSummary,
  WindowLabel,
} from '@/types/evidence';

/**
 * Builds the bounded record set an AI generation is allowed to see (Architecture.md §8).
 *
 * Everything here is read from persisted rows the engine already produced. The pack is
 * capped, hashed, and carries a confidence computed from how much evidence it actually
 * contains — the model reports that number, it does not choose it (PRD AI-7).
 */

const RULE_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

/** Caps keep the pack inside the context budget and bound what a prompt can cost. */
const CAPS = {
  transactions: 12,
  customers: 8,
  devices: 6,
  alerts: 8,
  links: 12,
  signals: 8,
  anomalies: 6,
} as const;

const WINDOW_DAYS: Record<WindowLabel, number> = { '24h': 1, '7d': 7, '30d': 30 };

/**
 * The dataset is deterministic and its newest row may be hours old, so windows are
 * measured from the latest transaction rather than the wall clock — the same choice the
 * scoring pass makes, for the same reason.
 */
async function datasetNow(): Promise<Date> {
  const latest = await db.transaction.findFirst({
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  return latest?.createdAt ?? new Date();
}

export interface BuildPackOptions {
  scopeType: EvidenceScopeType;
  scopeId?: string;
  window?: WindowLabel;
}

export async function buildEvidencePack(options: BuildPackOptions): Promise<EvidencePack | null> {
  const label = options.window ?? '7d';
  const end = await datasetNow();
  const start = new Date(end.getTime() - WINDOW_DAYS[label] * MS_PER_DAY);

  const pack =
    options.scopeType === 'TRANSACTION'
      ? await buildTransactionPack(options.scopeId ?? '', label, start, end)
      : options.scopeType === 'PORTFOLIO'
        ? await buildPortfolioPack(label, start, end)
        : await buildSubjectPack(options.scopeType, options.scopeId ?? '', label, start, end);

  return pack ? finalise(pack) : null;
}

/**
 * Collapses a subject's signals to one row per distinct finding.
 *
 * A rule fires per transaction, so a subject with forty payments can carry the same rule
 * and the same wording forty times. Listing them all overstates the evidence — it reads as
 * forty findings rather than one that recurred — and it collides with the key that names
 * the finding wherever it is rendered. `fires` is the field that already exists to say
 * "this happened n times", and the retained observation is the most severe instance, since
 * that is the one that drove the score.
 */
function rollUpSignals(
  rows: ReadonlyArray<{
    ruleId: string;
    observedValue: number;
    threshold: number;
    baseline: number | null;
    label: string;
  }>,
): SignalSummary[] {
  const byFinding = new Map<string, SignalSummary>();

  for (const row of rows) {
    const key = `${row.ruleId}::${row.label}`;
    const seen = byFinding.get(key);

    if (!seen) {
      byFinding.set(key, {
        ruleId: row.ruleId,
        ruleName: RULE_BY_ID.get(row.ruleId)?.name ?? row.ruleId,
        observedValue: row.observedValue,
        threshold: row.threshold,
        baseline: row.baseline,
        label: row.label,
        fires: 1,
      });
      continue;
    }

    seen.fires += 1;
    if (row.observedValue > seen.observedValue) {
      seen.observedValue = row.observedValue;
      seen.threshold = row.threshold;
      seen.baseline = row.baseline;
    }
  }

  return [...byFinding.values()].sort(
    (a, b) => b.fires - a.fires || a.ruleId.localeCompare(b.ruleId),
  );
}

/**
 * A customer or device under investigation, with the accounts linked to it.
 *
 * The metrics this pack carries are the ones a synthesis needs to describe scope — how
 * many payments and how much value — so they can be named rather than written.
 */
async function buildSubjectPack(
  scopeType: 'CUSTOMER' | 'DEVICE',
  scopeId: string,
  label: WindowLabel,
  start: Date,
  end: Date,
): Promise<Omit<EvidencePack, 'hash' | 'confidence' | 'truncated'> | null> {
  const where = scopeType === 'DEVICE' ? { deviceId: scopeId } : { customerId: scopeId };

  const exists =
    scopeType === 'DEVICE'
      ? await db.device.findUnique({ where: { id: scopeId }, select: { id: true } })
      : await db.customer.findUnique({ where: { id: scopeId }, select: { id: true } });
  if (!exists) return null;

  const [transactions, alerts, signals, linked] = await Promise.all([
    db.transaction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: CAPS.transactions,
      select: transactionSelect,
    }),
    db.alert.findMany({
      where: { entityId: scopeId },
      orderBy: { createdAt: 'desc' },
      take: CAPS.alerts,
      select: {
        id: true,
        title: true,
        severity: true,
        entityType: true,
        entityId: true,
        createdAt: true,
      },
    }),
    db.signal.findMany({
      where: { transaction: where },
      orderBy: { createdAt: 'desc' },
      take: CAPS.signals,
      select: {
        ruleId: true,
        observedValue: true,
        threshold: true,
        baseline: true,
        label: true,
      },
    }),
    expandForSubject(scopeType, scopeId, { depth: 2 }),
  ]);

  if (transactions.length === 0) return null;

  const totals = await db.transaction.aggregate({
    where,
    _count: true,
    _sum: { amountPaise: true },
  });

  const customerIds = [...new Set(linked.map((node) => node.id))].slice(0, CAPS.customers);
  const deviceIds = [
    ...new Set(transactions.map((t) => t.deviceId).filter((id): id is string => Boolean(id))),
  ].slice(0, CAPS.devices);

  const [customers, devices] = await Promise.all([
    loadCustomers(customerIds.length > 0 ? customerIds : [transactions[0]?.customerId ?? '']),
    loadDevices(deviceIds),
  ]);

  const formationSpanHours =
    linked.length > 1
      ? Math.round(
          (Math.max(...customers.map((c) => c.tenureDays)) -
            Math.min(...customers.map((c) => c.tenureDays))) *
            24,
        )
      : 0;

  return {
    scope: { type: scopeType, id: scopeId },
    window: { start: start.toISOString(), end: end.toISOString(), label },
    computed: {
      metrics: {
        transactionCount: metric('Payments', String(totals._count), totals._count),
        totalValue: metric(
          'Total value',
          formatPaise(totals._sum.amountPaise ?? 0n),
          (totals._sum.amountPaise ?? 0n).toString(),
        ),
        linkedAccounts: metric(
          'Linked accounts',
          String(Math.max(0, linked.length - 1)),
          Math.max(0, linked.length - 1),
        ),
        formationSpanHours: metric(
          'Account formation span (hours)',
          String(formationSpanHours),
          formationSpanHours,
        ),
        alertCount: metric('Alerts raised', String(alerts.length), alerts.length),
      },
      topSignals: rollUpSignals(signals),
      anomalies: [],
    },
    records: {
      transactions: transactions.map(toTxnEvidence),
      customers,
      devices,
      alerts: alerts.map((alert) => ({
        id: alert.id,
        title: alert.title,
        severity: alert.severity,
        entityType: alert.entityType,
        entityId: alert.entityId,
        createdAt: alert.createdAt.toISOString(),
      })),
      links: linked
        .filter((node) => node.viaId && node.linkType)
        .map((node) => ({
          fromId: node.viaId ?? '',
          toId: node.id,
          linkType: node.linkType ?? '',
        })),
    },
  };
}

async function buildPortfolioPack(
  label: WindowLabel,
  start: Date,
  end: Date,
): Promise<Omit<EvidencePack, 'hash' | 'confidence' | 'truncated'> | null> {
  const previousStart = new Date(start.getTime() - (end.getTime() - start.getTime()));

  const [metrics, previousMetrics, alerts, signals, anomalies, topTransactions] = await Promise.all(
    [
      windowMetrics(start, end),
      windowMetrics(previousStart, start),
      db.alert.findMany({
        where: { createdAt: { gte: start, lte: end } },
        orderBy: [{ severity: 'desc' }, { createdAt: 'desc' }],
        take: CAPS.alerts,
        select: {
          id: true,
          title: true,
          severity: true,
          entityType: true,
          entityId: true,
          createdAt: true,
        },
      }),
      db.signal.groupBy({
        by: ['ruleId'],
        where: { createdAt: { gte: start, lte: end } },
        _count: true,
        orderBy: { _count: { ruleId: 'desc' } },
        take: CAPS.signals,
      }),
      db.anomaly.findMany({
        where: {
          windowStart: { gte: start, lte: end },
          classification: { in: ['HIGH_RISK', 'CRITICAL'] },
        },
        orderBy: { windowStart: 'desc' },
        take: CAPS.anomalies,
        select: {
          type: true,
          classification: true,
          scope: true,
          observedValue: true,
          baseline: true,
          windowStart: true,
        },
      }),
      db.transaction.findMany({
        where: { createdAt: { gte: start, lte: end }, riskScore: { score: { gte: 60 } } },
        orderBy: { riskScore: { score: 'desc' } },
        take: CAPS.transactions,
        select: transactionSelect,
      }),
    ],
  );

  if (metrics.transactions === 0) return null;

  const deltaPercent =
    previousMetrics.compositeScore > 0
      ? ((metrics.compositeScore - previousMetrics.compositeScore) /
          previousMetrics.compositeScore) *
        100
      : 0;

  const customerIds = [...new Set(topTransactions.map((t) => t.customerId))].slice(
    0,
    CAPS.customers,
  );
  const deviceIds = [
    ...new Set(topTransactions.map((t) => t.deviceId).filter((id): id is string => Boolean(id))),
  ].slice(0, CAPS.devices);

  const [customers, devices, links] = await Promise.all([
    loadCustomers(customerIds),
    loadDevices(deviceIds),
    db.entityLink.findMany({
      where: { fromId: { in: customerIds } },
      take: CAPS.links,
      select: { fromId: true, toId: true, linkType: true },
    }),
  ]);

  return {
    scope: { type: 'PORTFOLIO' },
    window: { start: start.toISOString(), end: end.toISOString(), label },
    computed: {
      metrics: {
        compositeScore: metric(
          'Composite risk score',
          String(metrics.compositeScore),
          metrics.compositeScore,
        ),
        compositeScoreDelta: metric(
          `Change vs. prior ${label}`,
          formatDelta(deltaPercent),
          Math.round(deltaPercent * 10) / 10,
        ),
        exposure: metric(
          'Fraud exposure',
          formatPaise(metrics.exposurePaise),
          metrics.exposurePaise.toString(),
        ),
        transactions: metric(
          'Payments in window',
          String(metrics.transactions),
          metrics.transactions,
        ),
        highRiskTransactions: metric(
          'High-risk payments',
          String(metrics.highRisk),
          metrics.highRisk,
        ),
        failureRate: metric(
          'Failure rate',
          formatPercent(metrics.failureRate * 100),
          Math.round(metrics.failureRate * 1000) / 1000,
        ),
        openAlerts: metric('Alerts raised', String(alerts.length), alerts.length),
        disputes: metric('Disputes opened', String(metrics.disputes), metrics.disputes),
      },
      topSignals: signals.map((row) => ({
        ruleId: row.ruleId,
        ruleName: RULE_BY_ID.get(row.ruleId)?.name ?? row.ruleId,
        observedValue: row._count,
        threshold: 0,
        baseline: null,
        label: `${row._count} occurrences in the window`,
        fires: row._count,
      })),
      anomalies: anomalies.map((row) => ({
        type: row.type,
        classification: row.classification,
        scope: row.scope,
        observedValue: row.observedValue,
        baseline: row.baseline,
        windowStart: row.windowStart.toISOString(),
      })),
    },
    records: {
      transactions: topTransactions.map(toTxnEvidence),
      customers,
      devices,
      alerts: alerts.map((alert) => ({
        id: alert.id,
        title: alert.title,
        severity: alert.severity,
        entityType: alert.entityType,
        entityId: alert.entityId,
        createdAt: alert.createdAt.toISOString(),
      })),
      links: links.map((link) => ({
        fromId: link.fromId,
        toId: link.toId,
        linkType: link.linkType,
      })),
    },
  };
}

async function buildTransactionPack(
  transactionId: string,
  label: WindowLabel,
  start: Date,
  end: Date,
): Promise<Omit<EvidencePack, 'hash' | 'confidence' | 'truncated'> | null> {
  const transaction = await db.transaction.findUnique({
    where: { id: transactionId },
    select: {
      ...transactionSelect,
      signals: {
        select: {
          ruleId: true,
          observedValue: true,
          threshold: true,
          baseline: true,
          label: true,
        },
      },
    },
  });
  if (!transaction) return null;

  const [history, customers, devices, alerts] = await Promise.all([
    db.transaction.findMany({
      where: { customerId: transaction.customerId, id: { not: transaction.id } },
      orderBy: { createdAt: 'desc' },
      take: CAPS.transactions - 1,
      select: transactionSelect,
    }),
    loadCustomers([transaction.customerId]),
    loadDevices(transaction.deviceId ? [transaction.deviceId] : []),
    db.alert.findMany({
      where: { entityId: { in: [transaction.id, transaction.customerId] } },
      take: CAPS.alerts,
      select: {
        id: true,
        title: true,
        severity: true,
        entityType: true,
        entityId: true,
        createdAt: true,
      },
    }),
  ]);

  return {
    scope: { type: 'TRANSACTION', id: transactionId },
    window: { start: start.toISOString(), end: end.toISOString(), label },
    computed: {
      metrics: {
        score: metric(
          'Risk score',
          String(transaction.riskScore?.score ?? 0),
          transaction.riskScore?.score ?? 0,
        ),
        band: metric(
          'Risk band',
          humaniseEnum(transaction.riskScore?.band ?? 'LOW'),
          transaction.riskScore?.band ?? 'LOW',
        ),
        amount: metric(
          'Payment amount',
          formatPaise(transaction.amountPaise),
          transaction.amountPaise.toString(),
        ),
        signalsFired: metric(
          'Rules fired',
          String(transaction.signals.length),
          transaction.signals.length,
        ),
        customerHistory: metric('Customer payments', String(history.length), history.length),
      },
      topSignals: transaction.signals.map((signal) => ({
        ruleId: signal.ruleId,
        ruleName: RULE_BY_ID.get(signal.ruleId)?.name ?? signal.ruleId,
        observedValue: signal.observedValue,
        threshold: signal.threshold,
        baseline: signal.baseline,
        label: signal.label,
        fires: 1,
      })),
      anomalies: [],
    },
    records: {
      transactions: [toTxnEvidence(transaction), ...history.map(toTxnEvidence)],
      customers,
      devices,
      alerts: alerts.map((alert) => ({
        id: alert.id,
        title: alert.title,
        severity: alert.severity,
        entityType: alert.entityType,
        entityId: alert.entityId,
        createdAt: alert.createdAt.toISOString(),
      })),
      links: [],
    },
  };
}

const transactionSelect = {
  id: true,
  customerId: true,
  deviceId: true,
  amountPaise: true,
  status: true,
  createdAt: true,
  geoCity: true,
  merchantCategory: true,
  riskScore: { select: { score: true, band: true } },
} as const;

interface TransactionShape {
  id: string;
  customerId: string;
  deviceId: string | null;
  amountPaise: bigint;
  status: string;
  createdAt: Date;
  geoCity: string;
  merchantCategory: string;
  riskScore: { score: number; band: string } | null;
}

function toTxnEvidence(row: TransactionShape) {
  return {
    id: row.id,
    amountDisplay: formatPaise(row.amountPaise),
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    geoCity: row.geoCity,
    merchantCategory: row.merchantCategory,
    score: row.riskScore?.score ?? null,
    band: row.riskScore?.band ?? null,
    deviceId: row.deviceId,
    customerId: row.customerId,
  };
}

async function loadCustomers(ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db.customer.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      emailMasked: true,
      city: true,
      segment: true,
      tenureDays: true,
      _count: { select: { transactions: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    emailMasked: row.emailMasked,
    city: row.city,
    segment: row.segment,
    tenureDays: row.tenureDays,
    transactionCount: row._count.transactions,
  }));
}

async function loadDevices(ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db.device.findMany({
    where: { id: { in: ids } },
    select: { id: true, type: true, os: true, firstSeenAt: true },
  });

  return Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      type: row.type,
      os: row.os,
      firstSeenAt: row.firstSeenAt.toISOString(),
      distinctCustomers: (
        await db.transaction.findMany({
          where: { deviceId: row.id },
          distinct: ['customerId'],
          select: { customerId: true },
        })
      ).length,
    })),
  );
}

async function windowMetrics(start: Date, end: Date) {
  const [transactions, highRisk, failed, disputes, exposureRows] = await Promise.all([
    db.transaction.count({ where: { createdAt: { gte: start, lte: end } } }),
    db.transaction.count({
      where: { createdAt: { gte: start, lte: end }, riskScore: { score: { gte: 60 } } },
    }),
    db.transaction.count({
      where: { createdAt: { gte: start, lte: end }, status: 'FAILED' },
    }),
    db.dispute.count({ where: { openedAt: { gte: start, lte: end } } }),
    db.portfolioMetric.findMany({
      where: { windowStart: { gte: start, lte: end } },
      select: { compositeScore: true, exposurePaise: true },
    }),
  ]);

  const compositeScore =
    exposureRows.length > 0
      ? Math.round(
          exposureRows.reduce((sum, row) => sum + row.compositeScore, 0) / exposureRows.length,
        )
      : 0;

  return {
    transactions,
    highRisk,
    failureRate: transactions > 0 ? failed / transactions : 0,
    disputes,
    compositeScore,
    exposurePaise: exposureRows.reduce((sum, row) => sum + row.exposurePaise, 0n),
  };
}

function metric(label: string, display: string, raw: number | string): MetricValue {
  return { label, display, raw };
}

/**
 * Confidence from evidence completeness, and the canonical hash.
 *
 * Both are computed here so a generation can be traced back to exactly the pack it saw:
 * the hash is stored with the `AiGeneration` row.
 */
function finalise(pack: Omit<EvidencePack, 'hash' | 'confidence' | 'truncated'>): EvidencePack {
  const recordCount =
    pack.records.transactions.length +
    pack.records.customers.length +
    pack.records.devices.length +
    pack.records.alerts.length;

  const signalDepth = clamp(pack.computed.topSignals.length / 4, 0, 1);
  const recordDepth = clamp(recordCount / 15, 0, 1);
  const confidence =
    Math.round(clamp(0.35 + 0.4 * recordDepth + 0.25 * signalDepth, 0.1, 0.95) * 100) / 100;

  const truncated =
    pack.records.transactions.length >= CAPS.transactions ||
    pack.records.alerts.length >= CAPS.alerts;

  const canonical = JSON.stringify(pack);
  return {
    ...pack,
    confidence,
    truncated,
    hash: createHash('sha256').update(canonical).digest('hex'),
  };
}
