import 'server-only';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { NotFoundError } from '@/lib/errors';
import { requireRole } from '@/server/auth/guard';
import { listAuditTrail } from '@/server/services/audit.service';
import { humaniseEnum } from '@/lib/format';
import { CASE_STATUSES, type CaseStatus } from '@/domain/case/workflow';
import type { AlertSeverity, Page } from '@/types';
import { RULES } from '@/domain/risk-engine/registry';
import type { EvidencePack } from '@/types/evidence';
import type {
  CaseBoardColumn,
  CaseDetail,
  CaseEvent,
  CaseListItem,
  EvidenceBundleView,
} from '@/types/cases';

/**
 * Case read models (Architecture.md §12).
 *
 * Every loader begins with a role check, so a page cannot render a case by forgetting to
 * ask (Rules.md §9). The bundle is returned exactly as stored — never re-derived from
 * live data, which is the whole point of having frozen it.
 */

const DAY_MS = 86_400_000;

const listSelect = {
  id: true,
  severity: true,
  status: true,
  resolution: true,
  subjectType: true,
  subjectId: true,
  reason: true,
  createdAt: true,
  updatedAt: true,
  assignee: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  _count: { select: { decisions: true } },
} satisfies Prisma.CaseSelect;

type ListRow = Prisma.CaseGetPayload<{ select: typeof listSelect }>;

function toListItem(row: ListRow, now: number): CaseListItem {
  return {
    id: row.id,
    severity: row.severity as AlertSeverity,
    status: row.status,
    resolution: row.resolution,
    subjectType: row.subjectType,
    subjectId: row.subjectId,
    reason: row.reason,
    assignee: row.assignee,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ageDays: Math.max(0, Math.floor((now - row.createdAt.getTime()) / DAY_MS)),
    decisionCount: row._count.decisions,
  };
}

export interface CaseListOptions {
  status?: CaseStatus;
  severity?: AlertSeverity;
  assigneeId?: string;
  offset?: number;
  limit?: number;
}

export async function listCases(options: CaseListOptions = {}): Promise<Page<CaseListItem>> {
  await requireRole('VIEWER');

  const where: Prisma.CaseWhereInput = {
    ...(options.status ? { status: options.status } : {}),
    ...(options.severity ? { severity: options.severity } : {}),
    ...(options.assigneeId === 'unassigned'
      ? { assigneeId: null }
      : options.assigneeId
        ? { assigneeId: options.assigneeId }
        : {}),
  };

  const limit = Math.min(Math.max(1, options.limit ?? 50), 200);
  const offset = Math.max(0, options.offset ?? 0);
  const now = Date.now();

  const [rows, total] = await Promise.all([
    db.case.findMany({
      where,
      orderBy: [{ severity: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      skip: offset,
      take: limit,
      select: listSelect,
    }),
    db.case.count({ where }),
  ]);

  return { items: rows.map((row) => toListItem(row, now)), total, offset, limit };
}

/**
 * The board, one column per status.
 *
 * Oldest first inside a column on purpose: a case board sorted newest-first quietly buries
 * the case that has been waiting longest, which is the one most likely to matter.
 */
export async function getCaseBoard(): Promise<CaseBoardColumn[]> {
  await requireRole('VIEWER');

  const now = Date.now();
  const rows = await db.case.findMany({
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 200,
    select: listSelect,
  });

  return CASE_STATUSES.map((status) => ({
    status,
    cases: rows.filter((row) => row.status === status).map((row) => toListItem(row, now)),
  }));
}

export async function getCase(id: string): Promise<CaseDetail | null> {
  await requireRole('VIEWER');

  const row = await db.case.findUnique({
    where: { id },
    select: {
      ...listSelect,
      alertId: true,
      evidence: { select: { snapshot: true, hash: true, createdAt: true } },
      decisions: {
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          action: true,
          rationale: true,
          aiRecommendationId: true,
          createdAt: true,
          actor: { select: { id: true, name: true, role: true } },
        },
      },
      notes: {
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          body: true,
          createdAt: true,
          author: { select: { id: true, name: true } },
        },
      },
    },
  });
  if (!row) return null;

  const now = Date.now();
  const base = toListItem(row, now);

  const bundle = row.evidence
    ? projectBundle(
        row.evidence.snapshot as unknown as EvidencePack,
        row.evidence.hash,
        row.evidence.createdAt,
      )
    : null;

  return {
    ...base,
    alertId: row.alertId,
    bundle,
    decisions: row.decisions.map((decision, index) => ({
      id: decision.id,
      action: decision.action,
      rationale: decision.rationale,
      actor: decision.actor,
      createdAt: decision.createdAt.toISOString(),
      aiRecommendationId: decision.aiRecommendationId,
      // Newest first, so everything after the head has been superseded by a correction.
      superseded: index > 0,
    })),
    notes: row.notes.map((note) => ({
      id: note.id,
      body: note.body,
      author: note.author,
      createdAt: note.createdAt.toISOString(),
    })),
    events: await caseEvents(id),
  };
}

const RULE_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

/**
 * Reads the frozen pack for display. Nothing here recomputes: every figure shown is the
 * one that was stored, which is what makes the bundle evidence rather than a summary.
 */
function projectBundle(pack: EvidencePack, hash: string, createdAt: Date): EvidenceBundleView {
  return {
    hash,
    createdAt: createdAt.toISOString(),
    scope: { type: pack.scope.type, id: pack.scope.id ?? '' },
    window: pack.window,
    metrics: Object.entries(pack.computed.metrics)
      .map(([key, value]) => ({ key, label: value.label, display: value.display }))
      .sort((a, b) => a.key.localeCompare(b.key)),
    signals: pack.computed.topSignals.map((signal) => ({
      ruleId: signal.ruleId,
      ruleName: RULE_BY_ID.get(signal.ruleId)?.name ?? signal.ruleName,
      label: signal.label,
      observedValue: signal.observedValue,
      threshold: signal.threshold,
      baseline: signal.baseline,
      fires: signal.fires,
    })),
    transactions: pack.records.transactions.map((txn) => ({
      id: txn.id,
      amount: txn.amountDisplay,
      status: txn.status,
      createdAt: txn.createdAt,
      score: txn.score,
    })),
    alerts: pack.records.alerts.map((alert) => ({
      id: alert.id,
      title: alert.title,
      severity: alert.severity,
    })),
    customerIds: pack.records.customers.map((customer) => customer.id),
    deviceIds: pack.records.devices.map((device) => device.id),
  };
}

/**
 * The case's full history in one ordered list (Phases.md Phase 8 task 6).
 *
 * Audit entries and AI generations are merged rather than shown as two lists, because the
 * question a reviewer actually asks is "what happened here, in what order" — and an AI
 * generation is one of the things that happened.
 */
async function caseEvents(id: string): Promise<CaseEvent[]> {
  const [audit, generations] = await Promise.all([
    listAuditTrail('CASE', id, 200),
    db.aiGeneration.findMany({
      where: { caseId: id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        kind: true,
        model: true,
        promptVersion: true,
        evidenceHash: true,
        groundingFailures: true,
        createdAt: true,
      },
    }),
  ]);

  const events: CaseEvent[] = [
    ...audit.map((entry) => ({
      id: entry.id,
      kind: (entry.action === 'DECISION_RECORDED'
        ? 'DECISION'
        : entry.action === 'CASE_NOTE_ADDED'
          ? 'NOTE'
          : 'AUDIT') as CaseEvent['kind'],
      action: entry.action,
      actorName: entry.actorName,
      createdAt: entry.createdAt,
      detail: describeMetadata(entry.action, entry.metadata),
      provenance: null,
    })),
    ...generations.map((generation) => ({
      id: generation.id,
      kind: 'AI_GENERATION' as const,
      action: `AI_${generation.kind}`,
      actorName: null,
      createdAt: generation.createdAt.toISOString(),
      detail:
        generation.groundingFailures > 0
          ? `${generation.groundingFailures} claims withheld as unverifiable`
          : 'Generated and verified against the evidence',
      provenance: {
        model: generation.model,
        promptVersion: generation.promptVersion,
        evidenceHash: generation.evidenceHash,
      },
    })),
  ];

  return events.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function describeMetadata(action: string, metadata: unknown): string {
  if (typeof metadata !== 'object' || metadata === null) return '';
  const data = metadata as Record<string, unknown>;

  switch (action) {
    case 'CASE_CREATED':
      return `Evidence frozen at ${String(data.evidenceHash ?? '').slice(0, 12)}…`;
    case 'DECISION_RECORDED':
      return `${humaniseEnum(String(data.action))}${
        data.resolution ? ` · ${humaniseEnum(String(data.resolution))}` : ''
      }`;
    case 'CASE_STATUS_CHANGED':
      return `${humaniseEnum(String(data.from))} → ${humaniseEnum(String(data.to))}`;
    case 'CASE_ASSIGNED':
      return `Assigned to ${String(data.assigneeName ?? data.assigneeId ?? 'nobody')}`;
    case 'CASE_NOTE_ADDED':
      return 'Note added';
    default:
      return '';
  }
}

export async function requireCase(id: string): Promise<CaseDetail> {
  const record = await getCase(id);
  if (!record) throw new NotFoundError(`case ${id} not found`);
  return record;
}
