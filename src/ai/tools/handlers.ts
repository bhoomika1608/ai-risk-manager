import 'server-only';
import type { z } from 'zod';
import { db } from '@/lib/db';
import { requireRole } from '@/server/auth/guard';
import { expandForSubject } from '@/server/services/graph.service';
import { rankRelated, type RelatableTransaction } from '@/domain/investigation/related';
import { RULES } from '@/domain/risk-engine/registry';
import { formatPaise } from '@/lib/money';
import { humaniseEnum } from '@/lib/format';
import { toolSchemas, type ToolName } from './definitions';
import type {
  AlertEvidence,
  CustomerEvidence,
  DeviceEvidence,
  TxnEvidence,
} from '@/types/evidence';

/**
 * Tool handlers (Architecture.md §8).
 *
 * Each one re-checks authorization rather than trusting that the route already did: a
 * tool is an entry point the model can reach, and Rules.md §9 wants the check where the
 * data is read, not only where the request arrived.
 *
 * Handlers return two things — prose for the model to read, and the records it touched.
 * The records become the citable set for grounding, so the copilot can only cite what
 * its own tools actually returned.
 */

const RULE_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

export interface ToolRecords {
  transactions: TxnEvidence[];
  customers: CustomerEvidence[];
  devices: DeviceEvidence[];
  alerts: AlertEvidence[];
}

export interface ToolOutcome {
  /** What the model reads back. */
  text: string;
  records: ToolRecords;
  rowCount: number;
  /** One line for the trace the analyst sees. */
  summary: string;
}

const EMPTY: ToolRecords = { transactions: [], customers: [], devices: [], alerts: [] };

function records(over: Partial<ToolRecords> = {}): ToolRecords {
  return { ...EMPTY, ...over };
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

interface TxnRow {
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

function toTxn(row: TxnRow): TxnEvidence {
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

function describeTxn(txn: TxnEvidence): string {
  return `${txn.id} · ${txn.amountDisplay} · ${humaniseEnum(txn.status)} · score ${txn.score ?? 'unscored'} · ${txn.geoCity} · ${humaniseEnum(txn.merchantCategory)}${txn.deviceId ? ` · device ${txn.deviceId}` : ''}`;
}

/**
 * Runs one tool call. Invalid arguments are reported back to the model as a tool error
 * rather than thrown — a model that guessed a parameter should be told so and given the
 * chance to correct itself, not have the whole answer fail.
 */
export async function runTool(name: ToolName, rawArgs: unknown): Promise<ToolOutcome> {
  await requireRole('VIEWER');
  return neutralise(await dispatch(name, rawArgs ?? {}));
}

/**
 * Tool output is customer-controlled data (Rules.md §7.15). Angle brackets are escaped so
 * a value stored in a city or an alert title cannot forge a `</untrusted_data>` tag and
 * make the rest of the result read as though it came from the system.
 */
function neutralise(outcome: ToolOutcome): ToolOutcome {
  return {
    ...outcome,
    text: outcome.text.replaceAll('<', '\\u003c').replaceAll('>', '\\u003e'),
  };
}

async function dispatch(name: ToolName, input: unknown): Promise<ToolOutcome> {
  switch (name) {
    case 'get_transaction': {
      const parsed = toolSchemas.get_transaction.safeParse(input);
      return parsed.success ? getTransaction(parsed.data) : argError(name, parsed.error);
    }
    case 'get_customer_profile': {
      const parsed = toolSchemas.get_customer_profile.safeParse(input);
      return parsed.success ? getCustomerProfile(parsed.data) : argError(name, parsed.error);
    }
    case 'list_transactions': {
      const parsed = toolSchemas.list_transactions.safeParse(input);
      return parsed.success ? listTransactions(parsed.data) : argError(name, parsed.error);
    }
    case 'get_signals': {
      const parsed = toolSchemas.get_signals.safeParse(input);
      return parsed.success ? getSignals(parsed.data) : argError(name, parsed.error);
    }
    case 'get_related_entities': {
      const parsed = toolSchemas.get_related_entities.safeParse(input);
      return parsed.success ? getRelatedEntities(parsed.data) : argError(name, parsed.error);
    }
    case 'find_similar_transactions': {
      const parsed = toolSchemas.find_similar_transactions.safeParse(input);
      return parsed.success ? findSimilarTransactions(parsed.data) : argError(name, parsed.error);
    }
    case 'get_timeline': {
      const parsed = toolSchemas.get_timeline.safeParse(input);
      return parsed.success ? getTimeline(parsed.data) : argError(name, parsed.error);
    }
    case 'get_alerts': {
      const parsed = toolSchemas.get_alerts.safeParse(input);
      return parsed.success ? getAlerts(parsed.data) : argError(name, parsed.error);
    }
  }
}

/**
 * A rejected call is reported back to the model, not thrown. A model that guessed a
 * parameter should be told so and given a chance to correct itself; failing the whole
 * answer would lose the work it had already done.
 */
function argError(name: ToolName, error: z.ZodError): ToolOutcome {
  const reason = error.issues[0]?.message ?? 'invalid arguments';
  return {
    text: `TOOL_ERROR: ${reason}. Correct the arguments and try again.`,
    records: records(),
    rowCount: 0,
    summary: `${name} · rejected (${reason})`,
  };
}

async function getTransaction(args: z.infer<typeof toolSchemas.get_transaction>) {
  const row = await db.transaction.findUnique({
    where: { id: args.transactionId },
    select: {
      ...transactionSelect,
      signals: {
        select: { ruleId: true, observedValue: true, threshold: true, baseline: true, label: true },
      },
    },
  });

  if (!row) return notFound('transaction', args.transactionId, 'get_transaction');

  const txn = toTxn(row);
  const signalLines = row.signals.map(
    (signal) =>
      `  ${signal.ruleId} — ${signal.label} [observed ${signal.observedValue}, threshold ${signal.threshold}, baseline ${signal.baseline ?? 'n/a'}]`,
  );

  return {
    text: [
      describeTxn(txn),
      ...(signalLines.length > 0 ? ['Signals:', ...signalLines] : ['No rules fired.']),
    ].join('\n'),
    records: records({ transactions: [txn] }),
    rowCount: 1,
    summary: `get_transaction · ${args.transactionId} · ${row.signals.length} signals`,
  };
}

async function getCustomerProfile(args: z.infer<typeof toolSchemas.get_customer_profile>) {
  const row = await db.customer.findUnique({
    where: { id: args.customerId },
    select: {
      id: true,
      emailMasked: true,
      city: true,
      segment: true,
      tenureDays: true,
      _count: { select: { transactions: true } },
      riskScores: { orderBy: { computedAt: 'desc' }, take: 1, select: { score: true, band: true } },
    },
  });
  if (!row) return notFound('customer', args.customerId, 'get_customer_profile');

  const [failed, disputes] = await Promise.all([
    db.transaction.count({ where: { customerId: row.id, status: 'FAILED' } }),
    db.dispute.count({ where: { transaction: { customerId: row.id } } }),
  ]);

  const customer: CustomerEvidence = {
    id: row.id,
    emailMasked: row.emailMasked,
    city: row.city,
    segment: row.segment,
    tenureDays: row.tenureDays,
    transactionCount: row._count.transactions,
  };

  return {
    text: `${row.id} · ${row.emailMasked} · ${row.city} · ${humaniseEnum(row.segment)} · ${row.tenureDays} days old · ${row._count.transactions} payments · ${failed} declined · ${disputes} disputes · customer score ${row.riskScores[0]?.score ?? 'unscored'}`,
    records: records({ customers: [customer] }),
    rowCount: 1,
    summary: `get_customer_profile · ${args.customerId}`,
  };
}

async function listTransactions(args: z.infer<typeof toolSchemas.list_transactions>) {
  const rows = await db.transaction.findMany({
    where: {
      ...(args.customerId ? { customerId: args.customerId } : {}),
      ...(args.deviceId ? { deviceId: args.deviceId } : {}),
      ...(args.status ? { status: args.status } : {}),
      ...(args.minAmountPaise !== undefined
        ? { amountPaise: { gte: BigInt(args.minAmountPaise) } }
        : {}),
      ...(args.from || args.to
        ? {
            createdAt: {
              ...(args.from ? { gte: new Date(args.from) } : {}),
              ...(args.to ? { lte: new Date(args.to) } : {}),
            },
          }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: args.limit,
    select: transactionSelect,
  });

  const transactions = rows.map(toTxn);
  const scope = args.customerId ?? args.deviceId ?? 'unknown';

  return {
    text:
      transactions.length === 0
        ? `No payments matched for ${scope}.`
        : transactions.map(describeTxn).join('\n'),
    records: records({ transactions }),
    rowCount: transactions.length,
    summary: `list_transactions · ${scope} · ${transactions.length} rows`,
  };
}

async function getSignals(args: z.infer<typeof toolSchemas.get_signals>) {
  const rows = await db.signal.findMany({
    where: {
      ...(args.transactionId ? { transactionId: args.transactionId } : {}),
      ...(args.customerId ? { transaction: { customerId: args.customerId } } : {}),
      ...(args.ruleId ? { ruleId: args.ruleId } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: args.limit,
    select: {
      transactionId: true,
      ruleId: true,
      observedValue: true,
      threshold: true,
      baseline: true,
      label: true,
    },
  });

  const scope = args.transactionId ?? args.customerId ?? 'unknown';
  return {
    text:
      rows.length === 0
        ? `No signals recorded for ${scope}.`
        : rows
            .map(
              (signal) =>
                `${signal.transactionId} · ${signal.ruleId} (${RULE_BY_ID.get(signal.ruleId)?.name ?? signal.ruleId}) — ${signal.label} [observed ${signal.observedValue}, threshold ${signal.threshold}, baseline ${signal.baseline ?? 'n/a'}]`,
            )
            .join('\n'),
    records: records(),
    rowCount: rows.length,
    summary: `get_signals · ${scope} · ${rows.length} rows`,
  };
}

async function getRelatedEntities(args: z.infer<typeof toolSchemas.get_related_entities>) {
  const nodes = await expandForSubject(args.entityType, args.entityId, { depth: args.depth });
  if (nodes.length === 0) {
    return {
      text: `No linked accounts found for ${args.entityId}.`,
      records: records(),
      rowCount: 0,
      summary: `get_related_entities · ${args.entityId} · 0 linked`,
    };
  }

  const customerIds = nodes.map((node) => node.id);
  const rows = await db.customer.findMany({
    where: { id: { in: customerIds } },
    select: {
      id: true,
      emailMasked: true,
      city: true,
      segment: true,
      tenureDays: true,
      _count: { select: { transactions: true } },
    },
  });

  const customers: CustomerEvidence[] = rows.map((row) => ({
    id: row.id,
    emailMasked: row.emailMasked,
    city: row.city,
    segment: row.segment,
    tenureDays: row.tenureDays,
    transactionCount: row._count.transactions,
  }));

  return {
    text: nodes
      .map((node) =>
        node.depth === 0
          ? `${node.id} — the subject`
          : `${node.id} — ${node.linkType ?? 'linked'} with ${node.viaId ?? 'unknown'} (depth ${node.depth})`,
      )
      .join('\n'),
    records: records({ customers }),
    rowCount: nodes.length,
    summary: `get_related_entities · ${args.entityId} · ${Math.max(0, nodes.length - 1)} linked`,
  };
}

async function findSimilarTransactions(
  args: z.infer<typeof toolSchemas.find_similar_transactions>,
) {
  const subject = await db.transaction.findUnique({
    where: { id: args.transactionId },
    select: transactionSelect,
  });
  if (!subject) return notFound('transaction', args.transactionId, 'find_similar_transactions');

  const candidates = await db.transaction.findMany({
    where: {
      OR: [
        { customerId: subject.customerId },
        ...(subject.deviceId ? [{ deviceId: subject.deviceId }] : []),
      ],
      id: { not: subject.id },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: transactionSelect,
  });

  const relatable: RelatableTransaction = {
    id: subject.id,
    customerId: subject.customerId,
    deviceId: subject.deviceId,
    amountPaise: subject.amountPaise,
    geoCity: subject.geoCity,
    createdAt: subject.createdAt,
  };

  const wanted = new Set(args.by.map((dimension) => dimension.toUpperCase()));
  const ranked = rankRelated(relatable, candidates)
    // Honour the dimensions asked for rather than returning everything related.
    .filter((entry) =>
      entry.reasons.some((reason) => wanted.has(reason === 'AMOUNT_BAND' ? 'AMOUNT' : reason)),
    )
    .slice(0, args.limit);

  const transactions = ranked.map((entry) => toTxn(entry.transaction));

  return {
    text:
      ranked.length === 0
        ? `No payments resemble ${args.transactionId} on ${args.by.join(', ')}.`
        : ranked
            .map((entry) => `${describeTxn(toTxn(entry.transaction))} — ${entry.explanation}`)
            .join('\n'),
    records: records({ transactions }),
    rowCount: ranked.length,
    summary: `find_similar_transactions · ${args.transactionId} · ${ranked.length} rows`,
  };
}

async function getTimeline(args: z.infer<typeof toolSchemas.get_timeline>) {
  const scope =
    args.entityType === 'DEVICE'
      ? { deviceId: args.entityId }
      : args.entityType === 'CUSTOMER'
        ? { customerId: args.entityId }
        : { id: args.entityId };

  const rows = await db.transaction.findMany({
    where: {
      ...scope,
      ...(args.from || args.to
        ? {
            createdAt: {
              ...(args.from ? { gte: new Date(args.from) } : {}),
              ...(args.to ? { lte: new Date(args.to) } : {}),
            },
          }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: args.limit,
    select: transactionSelect,
  });

  const transactions = rows.map(toTxn);
  return {
    text:
      transactions.length === 0
        ? `No events for ${args.entityId}.`
        : transactions.map((txn) => `${txn.createdAt} · ${describeTxn(txn)}`).join('\n'),
    records: records({ transactions }),
    rowCount: transactions.length,
    summary: `get_timeline · ${args.entityId} · ${transactions.length} events`,
  };
}

async function getAlerts(args: z.infer<typeof toolSchemas.get_alerts>) {
  const rows = await db.alert.findMany({
    where: {
      ...(args.entityId ? { entityId: args.entityId } : {}),
      ...(args.severity ? { severity: args.severity } : {}),
      ...(args.status ? { status: args.status } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: args.limit,
    select: {
      id: true,
      title: true,
      severity: true,
      entityType: true,
      entityId: true,
      createdAt: true,
    },
  });

  const alerts: AlertEvidence[] = rows.map((row) => ({
    id: row.id,
    title: row.title,
    severity: row.severity,
    entityType: row.entityType,
    entityId: row.entityId,
    createdAt: row.createdAt.toISOString(),
  }));

  return {
    text:
      alerts.length === 0
        ? 'No alerts matched.'
        : alerts
            .map(
              (alert) =>
                `${alert.id} · ${alert.severity} · ${alert.title} · about ${alert.entityType} ${alert.entityId}`,
            )
            .join('\n'),
    records: records({ alerts }),
    rowCount: alerts.length,
    summary: `get_alerts · ${args.entityId ?? 'all'} · ${alerts.length} rows`,
  };
}

function notFound(kind: string, id: string, tool: string): ToolOutcome {
  return {
    text: `No ${kind} exists with identifier ${id}.`,
    records: records(),
    rowCount: 0,
    summary: `${tool} · ${id} · not found`,
  };
}

/** Devices are cited via the graph rather than returned directly; kept for completeness. */
export type { DeviceEvidence };
