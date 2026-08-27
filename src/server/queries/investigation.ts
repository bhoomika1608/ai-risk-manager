import 'server-only';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { distinctStrings } from '@/lib/refs';
import { requireRole } from '@/server/auth/guard';
import { expandForSubject } from '@/server/services/graph.service';
import { RULES } from '@/domain/risk-engine/registry';
import { rankRelated, type RelatableTransaction } from '@/domain/investigation/related';
import { formatPaise } from '@/lib/money';
import { humaniseEnum } from '@/lib/format';
import type { RiskBand } from '@/types';
import type { SignalDetail, TransactionStatus } from '@/types/transactions';
import type {
  EvidenceRecord,
  GraphNode,
  InvestigationSubject,
  InvestigationWorkspace,
  RelatedTransaction,
  SubjectType,
  TimelineEvent,
} from '@/types/investigation';

/**
 * The investigation workspace loader (PRD §6.5).
 *
 * Everything it returns is read from persisted records — signals, scores, alerts and
 * links the engine already produced. Nothing here recomputes a score or invents a fact
 * (Rules.md §8.5, §16.3).
 */

const RULE_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

const RELATED_LIMIT = 25;
const TIMELINE_LIMIT = 120;
const CANDIDATE_LIMIT = 400;

/** Which concrete entities a subject resolves to. Null when the subject does not exist. */
interface ResolvedSubject {
  type: SubjectType;
  id: string;
  customerId: string | null;
  deviceId: string | null;
  transactionId: string | null;
}

async function resolveSubject(type: SubjectType, id: string): Promise<ResolvedSubject | null> {
  switch (type) {
    case 'TRANSACTION': {
      const transaction = await db.transaction.findUnique({
        where: { id },
        select: { id: true, customerId: true, deviceId: true },
      });
      return transaction
        ? {
            type,
            id,
            customerId: transaction.customerId,
            deviceId: transaction.deviceId,
            transactionId: transaction.id,
          }
        : null;
    }
    case 'CUSTOMER': {
      const customer = await db.customer.findUnique({ where: { id }, select: { id: true } });
      return customer ? { type, id, customerId: id, deviceId: null, transactionId: null } : null;
    }
    case 'DEVICE': {
      const device = await db.device.findUnique({ where: { id }, select: { id: true } });
      return device ? { type, id, customerId: null, deviceId: id, transactionId: null } : null;
    }
  }
}

/**
 * Whether a subject can actually be investigated.
 *
 * Used by the alert hand-off: some alerts carry an entity reference that is a series
 * name rather than a record (an anomaly's merchant category, for instance), and offering
 * a link to it would produce a dead end.
 */
export async function investigationSubjectExists(type: SubjectType, id: string): Promise<boolean> {
  await requireRole('VIEWER');
  return (await resolveSubject(type, id)) !== null;
}

export async function getInvestigationWorkspace(
  type: SubjectType,
  id: string,
): Promise<InvestigationWorkspace | null> {
  await requireRole('VIEWER');

  const resolved = await resolveSubject(type, id);
  if (!resolved) return null;

  const scope = subjectScope(resolved);

  const [transactions, disputes, refunds, alerts, record] = await Promise.all([
    db.transaction.findMany({
      where: scope,
      orderBy: { createdAt: 'desc' },
      take: CANDIDATE_LIMIT,
      select: {
        id: true,
        customerId: true,
        deviceId: true,
        amountPaise: true,
        status: true,
        createdAt: true,
        geoCity: true,
        geoCountry: true,
        merchantCategory: true,
        riskScore: { select: { score: true, band: true, confidence: true } },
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
      },
    }),
    db.dispute.findMany({
      where: { transaction: scope },
      orderBy: { openedAt: 'desc' },
      take: 50,
      select: { id: true, transactionId: true, reasonCode: true, status: true, openedAt: true },
    }),
    db.refund.findMany({
      where: { transaction: scope },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, transactionId: true, reason: true, amountPaise: true, createdAt: true },
    }),
    findAlertsForSubject(resolved),
    db.investigation.findUnique({
      where: { subjectType_subjectId: { subjectType: type, subjectId: id } },
      select: {
        id: true,
        status: true,
        resolution: true,
        createdAt: true,
        updatedAt: true,
        openedBy: { select: { name: true } },
        notes: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            body: true,
            createdAt: true,
            authorId: true,
            author: { select: { name: true } },
          },
        },
      },
    }),
  ]);

  if (transactions.length === 0 && type !== 'CUSTOMER' && type !== 'DEVICE') return null;

  const device = resolved.deviceId
    ? await db.device.findUnique({
        where: { id: resolved.deviceId },
        select: { id: true, type: true, os: true, browser: true, firstSeenAt: true },
      })
    : null;

  const focus = resolved.transactionId
    ? transactions.find((transaction) => transaction.id === resolved.transactionId)
    : transactions[0];

  const signals: SignalDetail[] = focus ? toSignalDetails(focus.signals) : [];

  return {
    subject: await buildSubject(resolved, focus ?? null),
    signals,
    timeline: buildTimeline({ transactions, disputes, refunds, alerts, device }),
    related: focus ? buildRelated(focus, transactions) : [],
    graph: await buildGraph(resolved),
    evidence: await buildEvidence(transactions),
    notes: (record?.notes ?? []).map((note) => ({
      id: note.id,
      authorId: note.authorId,
      authorName: note.author.name,
      body: note.body,
      createdAt: note.createdAt.toISOString(),
    })),
    record: record
      ? {
          id: record.id,
          status: record.status,
          resolution: record.resolution,
          openedByName: record.openedBy.name,
          createdAt: record.createdAt.toISOString(),
          updatedAt: record.updatedAt.toISOString(),
        }
      : null,
    alerts: alerts.map((alert) => ({
      id: alert.id,
      title: alert.title,
      severity: alert.severity,
      createdAt: alert.createdAt.toISOString(),
    })),
    stats: buildStats(transactions, disputes.length),
  };
}

/**
 * Which payments belong to this investigation.
 *
 * A transaction is investigated in the context of its customer: one payment in isolation
 * has no timeline and nothing to be related to.
 */
function subjectScope(resolved: ResolvedSubject): Prisma.TransactionWhereInput {
  if (resolved.type === 'DEVICE' && resolved.deviceId) return { deviceId: resolved.deviceId };
  if (resolved.customerId) return { customerId: resolved.customerId };
  // A resolved subject always carries one of the two; this keeps the query total.
  return { id: resolved.id };
}

async function findAlertsForSubject(resolved: ResolvedSubject) {
  const entityIds = [resolved.transactionId, resolved.customerId, resolved.deviceId].filter(
    (value): value is string => Boolean(value),
  );
  if (entityIds.length === 0) return [];

  return db.alert.findMany({
    where: { entityId: { in: entityIds } },
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: { id: true, title: true, severity: true, createdAt: true },
  });
}

/** The transaction shape this module loads, stated once. */
interface SignalRow {
  id: string;
  ruleId: string;
  normalizedSeverity: number;
  weight: number;
  observedValue: number;
  threshold: number;
  baseline: number | null;
  label: string;
  evidenceRefs: Prisma.JsonValue;
}

interface TransactionRow {
  id: string;
  customerId: string;
  deviceId: string | null;
  amountPaise: bigint;
  status: TransactionStatus;
  createdAt: Date;
  geoCity: string;
  geoCountry: string;
  merchantCategory: string;
  riskScore: { score: number; band: RiskBand; confidence: number } | null;
  signals: SignalRow[];
}

function toSignalDetails(signals: SignalRow[]): SignalDetail[] {
  return signals
    .map((signal) => {
      const rule = RULE_BY_ID.get(signal.ruleId);
      return {
        id: signal.id,
        ruleId: signal.ruleId,
        ruleName: rule?.name ?? signal.ruleId,
        ruleDescription: rule?.description ?? '',
        category: rule?.category ?? 'BEHAVIOURAL',
        severity: rule?.severity ?? ('MEDIUM' as const),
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
}

async function buildSubject(
  resolved: ResolvedSubject,
  focus: TransactionRow | null,
): Promise<InvestigationSubject> {
  const base = {
    type: resolved.type,
    id: resolved.id,
    customerId: resolved.customerId,
    deviceId: resolved.deviceId,
    transactionId: resolved.transactionId,
  };

  if (resolved.type === 'TRANSACTION' && focus) {
    return {
      ...base,
      title: formatPaise(focus.amountPaise),
      subtitle: `${humaniseEnum(focus.status)} · ${humaniseEnum(focus.merchantCategory)} · ${focus.geoCity}, ${focus.geoCountry}`,
      score: focus.riskScore?.score ?? null,
      band: focus.riskScore?.band ?? null,
      confidence: focus.riskScore?.confidence ?? null,
    };
  }

  if (resolved.type === 'CUSTOMER' && resolved.customerId) {
    const [customer, score] = await Promise.all([
      db.customer.findUnique({
        where: { id: resolved.customerId },
        select: { emailMasked: true, city: true, country: true, segment: true, tenureDays: true },
      }),
      db.customerRiskScore.findFirst({
        where: { customerId: resolved.customerId },
        orderBy: { computedAt: 'desc' },
        select: { score: true, band: true, confidence: true },
      }),
    ]);

    return {
      ...base,
      title: resolved.customerId,
      subtitle: customer
        ? `${customer.emailMasked} · ${customer.city}, ${customer.country} · ${humaniseEnum(customer.segment)} · ${customer.tenureDays} days`
        : 'Customer',
      score: score?.score ?? null,
      band: score?.band ?? null,
      confidence: score?.confidence ?? null,
    };
  }

  const device = resolved.deviceId
    ? await db.device.findUnique({
        where: { id: resolved.deviceId },
        select: { type: true, os: true, browser: true, firstSeenAt: true },
      })
    : null;

  return {
    ...base,
    title: resolved.id,
    subtitle: device ? `${humaniseEnum(device.type)} · ${device.os} · ${device.browser}` : 'Device',
    score: null,
    band: null,
    confidence: null,
  };
}

interface TimelineInput {
  transactions: TransactionRow[];
  disputes: Array<{
    id: string;
    transactionId: string;
    reasonCode: string;
    status: string;
    openedAt: Date;
  }>;
  refunds: Array<{
    id: string;
    transactionId: string;
    reason: string;
    amountPaise: bigint;
    createdAt: Date;
  }>;
  alerts: Array<{ id: string; title: string; severity: string; createdAt: Date }>;
  device: { id: string; type: string; os: string; browser: string; firstSeenAt: Date } | null;
}

/** Every event that happened to the subject, newest first. */
function buildTimeline(input: TimelineInput): TimelineEvent[] {
  const events: TimelineEvent[] = [];

  for (const transaction of input.transactions) {
    const failed = transaction.status === 'FAILED';
    events.push({
      id: `tl_txn_${transaction.id}`,
      kind: failed ? 'FAILED_PAYMENT' : 'TRANSACTION',
      at: transaction.createdAt.toISOString(),
      title: failed
        ? `Payment declined · ${formatPaise(transaction.amountPaise)}`
        : `Payment ${humaniseEnum(transaction.status).toLowerCase()} · ${formatPaise(transaction.amountPaise)}`,
      detail: `${humaniseEnum(transaction.merchantCategory)} · ${transaction.geoCity}${transaction.deviceId ? ` · ${transaction.deviceId}` : ''}`,
      transactionId: transaction.id,
      amountPaise: transaction.amountPaise.toString(),
      score: transaction.riskScore?.score ?? null,
      band: transaction.riskScore?.band ?? null,
      // Marked when the engine actually fired a rule on it, not by a UI threshold.
      flagged: transaction.signals.length > 0,
    });
  }

  for (const dispute of input.disputes) {
    events.push({
      id: `tl_dsp_${dispute.id}`,
      kind: 'DISPUTE',
      at: dispute.openedAt.toISOString(),
      title: `Dispute opened · ${humaniseEnum(dispute.reasonCode)}`,
      detail: `${humaniseEnum(dispute.status)} · against ${dispute.transactionId}`,
      transactionId: dispute.transactionId,
      amountPaise: null,
      score: null,
      band: null,
      flagged: true,
    });
  }

  for (const refund of input.refunds) {
    events.push({
      id: `tl_rfd_${refund.id}`,
      kind: 'REFUND',
      at: refund.createdAt.toISOString(),
      title: `Refunded · ${formatPaise(refund.amountPaise)}`,
      detail: `${humaniseEnum(refund.reason)} · against ${refund.transactionId}`,
      transactionId: refund.transactionId,
      amountPaise: refund.amountPaise.toString(),
      score: null,
      band: null,
      flagged: false,
    });
  }

  for (const alert of input.alerts) {
    events.push({
      id: `tl_alr_${alert.id}`,
      kind: 'ALERT',
      at: alert.createdAt.toISOString(),
      title: alert.title,
      detail: `${humaniseEnum(alert.severity)} alert raised`,
      transactionId: null,
      amountPaise: null,
      score: null,
      band: null,
      flagged: true,
    });
  }

  if (input.device) {
    events.push({
      id: `tl_dev_${input.device.id}`,
      kind: 'DEVICE_FIRST_SEEN',
      at: input.device.firstSeenAt.toISOString(),
      title: `Device first seen · ${input.device.id}`,
      detail: `${humaniseEnum(input.device.type)} · ${input.device.os} · ${input.device.browser}`,
      transactionId: null,
      amountPaise: null,
      score: null,
      band: null,
      flagged: false,
    });
  }

  return events
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, TIMELINE_LIMIT);
}

function buildRelated(focus: TransactionRow, candidates: TransactionRow[]): RelatedTransaction[] {
  const subject: RelatableTransaction = {
    id: focus.id,
    customerId: focus.customerId,
    deviceId: focus.deviceId,
    amountPaise: focus.amountPaise,
    geoCity: focus.geoCity,
    createdAt: focus.createdAt,
  };

  return rankRelated(subject, candidates)
    .slice(0, RELATED_LIMIT)
    .map((entry) => ({
      id: entry.transaction.id,
      createdAt: entry.transaction.createdAt.toISOString(),
      customerId: entry.transaction.customerId,
      deviceId: entry.transaction.deviceId,
      amountPaise: entry.transaction.amountPaise.toString(),
      status: entry.transaction.status,
      geoCity: entry.transaction.geoCity,
      score: entry.transaction.riskScore?.score ?? null,
      band: entry.transaction.riskScore?.band ?? null,
      reasons: entry.reasons,
      explanation: entry.explanation,
    }));
}

async function buildGraph(resolved: ResolvedSubject): Promise<GraphNode[]> {
  const nodes = await expandForSubject(resolved.type, resolved.id, { depth: 2 });
  return nodes.map((node) => ({
    id: node.id,
    depth: node.depth,
    linkType: node.linkType,
    strength: node.strength,
    viaId: node.viaId,
    isSubject: node.id === resolved.customerId,
  }));
}

/**
 * Every record cited by a signal on this subject, with whether it still resolves.
 *
 * An unresolvable reference is shown as unresolved rather than hidden: the evidence tab
 * exists so an analyst can check the engine's claims, which means it has to be able to
 * show one failing.
 */
async function buildEvidence(transactions: TransactionRow[]): Promise<EvidenceRecord[]> {
  const citedBy = new Map<string, Set<string>>();
  for (const transaction of transactions) {
    for (const signal of transaction.signals) {
      for (const reference of distinctStrings(signal.evidenceRefs)) {
        const set = citedBy.get(reference) ?? new Set<string>();
        set.add(signal.ruleId);
        citedBy.set(reference, set);
      }
    }
  }

  const references = [...citedBy.keys()].sort();
  if (references.length === 0) return [];

  const byPrefix = (prefix: string) => references.filter((ref) => ref.startsWith(prefix));

  const [txns, customers, devices, methods, disputes] = await Promise.all([
    db.transaction.findMany({
      where: { id: { in: byPrefix('txn_') } },
      select: { id: true, amountPaise: true, status: true, createdAt: true },
    }),
    db.customer.findMany({
      where: { id: { in: byPrefix('cust_') } },
      select: { id: true, emailMasked: true, city: true },
    }),
    db.device.findMany({
      where: { id: { in: byPrefix('dev_') } },
      select: { id: true, type: true, os: true },
    }),
    db.paymentMethod.findMany({
      where: { id: { in: byPrefix('pm_') } },
      select: { id: true, type: true, last4: true },
    }),
    db.dispute.findMany({
      where: { id: { in: byPrefix('dsp_') } },
      select: { id: true, reasonCode: true, status: true },
    }),
  ]);

  const summaries = new Map<string, { kind: EvidenceRecord['kind']; summary: string }>();
  for (const row of txns) {
    summaries.set(row.id, {
      kind: 'TRANSACTION',
      summary: `${formatPaise(row.amountPaise)} · ${humaniseEnum(row.status)}`,
    });
  }
  for (const row of customers) {
    summaries.set(row.id, { kind: 'CUSTOMER', summary: `${row.emailMasked} · ${row.city}` });
  }
  for (const row of devices) {
    summaries.set(row.id, { kind: 'DEVICE', summary: `${humaniseEnum(row.type)} · ${row.os}` });
  }
  for (const row of methods) {
    summaries.set(row.id, {
      kind: 'PAYMENT_METHOD',
      summary: `${humaniseEnum(row.type)}${row.last4 ? ` ····${row.last4}` : ''}`,
    });
  }
  for (const row of disputes) {
    summaries.set(row.id, {
      kind: 'DISPUTE',
      summary: `${humaniseEnum(row.reasonCode)} · ${humaniseEnum(row.status)}`,
    });
  }

  return references.map((reference) => {
    const found = summaries.get(reference);
    return {
      reference,
      kind: found?.kind ?? 'UNKNOWN',
      resolved: Boolean(found),
      summary: found?.summary ?? 'This reference does not resolve to a stored record.',
      citedBy: [...(citedBy.get(reference) ?? [])].sort(),
    };
  });
}

function buildStats(
  transactions: TransactionRow[],
  disputeCount: number,
): InvestigationWorkspace['stats'] {
  const times = transactions.map((transaction) => transaction.createdAt.getTime());
  return {
    transactionCount: transactions.length,
    failedCount: transactions.filter((transaction) => transaction.status === 'FAILED').length,
    disputeCount,
    totalPaise: transactions
      .reduce((sum, transaction) => sum + transaction.amountPaise, 0n)
      .toString(),
    firstSeen: times.length > 0 ? new Date(Math.min(...times)).toISOString() : null,
    lastSeen: times.length > 0 ? new Date(Math.max(...times)).toISOString() : null,
  };
}
