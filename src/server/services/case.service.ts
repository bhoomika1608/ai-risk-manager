import 'server-only';
import type { EntityType, Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { buildEvidencePack } from './evidence.service';
import { recordAuditEntry } from './audit.service';
import {
  caseId as formatCaseId,
  canTransition,
  outcomeOf,
  requiresRationale,
  statusAfter,
  RATIONALE_MIN_LENGTH,
  RATIONALE_MAX_LENGTH,
  type CaseStatus,
  type DecisionAction,
} from '@/domain/case/workflow';
import type { AlertSeverity } from '@/types';
import type { FalsePositiveCount } from '@/types/cases';
import type { EvidencePack } from '@/types/evidence';
import { RULES } from '@/domain/risk-engine/registry';

/**
 * Case lifecycle (PRD §6.7, Architecture.md §14).
 *
 * Three properties this module exists to guarantee:
 *
 *  - **The evidence bundle is frozen at creation.** It is snapshotted, hashed and never
 *    rewritten, so a decision can always be read against what was actually on screen when
 *    it was taken — not against data that has since been rescored.
 *  - **Decisions are append-only.** There is no update and no delete here, and nothing
 *    else writes to `Decision`. A correction is another decision; both stay visible.
 *  - **Nothing here executes anything.** `recordDecision` writes a row, moves a status and
 *    audits. It does not block a customer, hold funds or call out to any system, and it
 *    must not grow the ability to (Rules.md §0.3).
 */

const RULE_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

/** Only these three carry enough evidence to snapshot a case against. */
export const CASE_SUBJECT_TYPES = ['TRANSACTION', 'CUSTOMER', 'DEVICE'] as const;
export type CaseSubjectType = (typeof CASE_SUBJECT_TYPES)[number];

export interface CreateCaseInput {
  subjectType: CaseSubjectType;
  subjectId: string;
  reason: string;
  severity: AlertSeverity;
  actorId: string;
  alertId?: string;
}

/**
 * Opens a case and freezes its evidence in one transaction.
 *
 * The snapshot is built *before* the transaction, because it reads widely and a long read
 * inside a write transaction is how a demo database ends up deadlocked. The consequence
 * is that the bundle reflects the moment the promotion was requested rather than the
 * moment it committed; a few milliseconds of skew is the honest cost, and it is the
 * bundle's own `createdAt` that is authoritative.
 */
export async function createCase(input: CreateCaseInput): Promise<{ id: string }> {
  const reason = input.reason.trim();
  if (reason.length < 10) {
    throw new ValidationError('Say in a sentence why this needs a case.');
  }

  const existing = await db.case.findFirst({
    where: {
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      status: { not: 'RESOLVED' },
    },
    select: { id: true },
  });
  if (existing) {
    throw new ConflictError(`an open case already exists for this subject: ${existing.id}`);
  }

  const pack = await buildEvidencePack({
    scopeType: input.subjectType,
    scopeId: input.subjectId,
    window: '30d',
  });
  if (!pack) {
    throw new NotFoundError('There is no evidence to snapshot for this subject.');
  }

  // The snapshot is the pack itself, not a projection of it. Storing anything less would
  // mean the bundle could not later be re-grounded against, and "byte-identical to what
  // was shown" would be a claim rather than a property.
  const snapshot = pack;
  const hash = pack.hash;
  const at = new Date();

  const id = await withCaseId(async (candidate, tx) => {
    await tx.case.create({
      data: {
        id: candidate,
        severity: input.severity,
        status: 'NEW',
        subjectType: input.subjectType satisfies EntityType,
        subjectId: input.subjectId,
        reason,
        createdById: input.actorId,
        ...(input.alertId ? { alertId: input.alertId } : {}),
        createdAt: at,
      },
      select: { id: true },
    });

    await tx.evidenceBundle.create({
      data: {
        id: `bun_${candidate.toLowerCase().replaceAll('-', '_')}`,
        caseId: candidate,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        hash,
        createdAt: at,
      },
    });

    await recordAuditEntry(
      {
        actorId: input.actorId,
        action: 'CASE_CREATED',
        entityType: 'CASE',
        entityId: candidate,
        metadata: {
          subjectType: input.subjectType,
          subjectId: input.subjectId,
          evidenceHash: hash,
          ...(input.alertId ? { alertId: input.alertId } : {}),
        },
      },
      tx,
    );
  });

  logger.info('case created', { caseId: id, subjectId: input.subjectId, evidenceHash: hash });
  return { id };
}

/**
 * Allocates `CASE-YYYY-NNNN` and runs the creation with it.
 *
 * The sequence is derived from what is already stored rather than a counter table, and a
 * unique-constraint collision under concurrency is retried rather than pre-empted with a
 * lock. That is the right trade for a single-process demo; a multi-writer deployment
 * wants a real sequence, which is noted in Architecture §17 rather than pretended away.
 */
async function withCaseId(
  run: (id: string, tx: Prisma.TransactionClient) => Promise<void>,
): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `CASE-${year}-`;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const taken = await db.case.count({ where: { id: { startsWith: prefix } } });
    const candidate = formatCaseId(year, taken + 1 + attempt);

    try {
      await db.$transaction(async (tx) => run(candidate, tx));
      return candidate;
    } catch (error) {
      if (isUniqueViolation(error)) continue;
      throw error;
    }
  }

  throw new ConflictError('could not allocate a case number after five attempts');
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002'
  );
}

export interface RecordDecisionInput {
  caseId: string;
  actorId: string;
  action: DecisionAction;
  rationale: string;
  aiRecommendationId?: string;
}

/**
 * Records a decision. It does not carry one out.
 *
 * The `Decision` row, the case status and the audit entry commit together: a decision
 * that landed without its audit entry would be worse than one that failed outright, and a
 * case whose status disagrees with its own decision history is unreadable.
 */
export async function recordDecision(input: RecordDecisionInput): Promise<{ id: string }> {
  const rationale = input.rationale.trim();

  if (requiresRationale(input.action) && rationale.length < RATIONALE_MIN_LENGTH) {
    throw new ValidationError(
      `Say why in at least ${RATIONALE_MIN_LENGTH} characters. This is the part a reviewer will read.`,
    );
  }
  if (rationale.length > RATIONALE_MAX_LENGTH) {
    throw new ValidationError('That rationale is too long.');
  }

  const record = await db.case.findUnique({
    where: { id: input.caseId },
    select: { id: true, status: true },
  });
  if (!record) throw new NotFoundError('That case does not exist.');

  const at = new Date();
  const id = `dec_${at.getTime().toString(36)}${Math.floor(Math.random() * 1_296).toString(36)}`;
  const resolution = outcomeOf(input.action);

  await db.$transaction(async (tx) => {
    await tx.decision.create({
      data: {
        id,
        caseId: input.caseId,
        actorId: input.actorId,
        action: input.action,
        rationale,
        ...(input.aiRecommendationId ? { aiRecommendationId: input.aiRecommendationId } : {}),
        createdAt: at,
      },
    });

    await tx.case.update({
      where: { id: input.caseId },
      data: { status: statusAfter(input.action), resolution },
    });

    await recordAuditEntry(
      {
        actorId: input.actorId,
        action: 'DECISION_RECORDED',
        entityType: 'CASE',
        entityId: input.caseId,
        metadata: {
          decisionId: id,
          action: input.action,
          resolution,
          previousStatus: record.status,
          ...(input.aiRecommendationId
            ? { aiRecommendationId: input.aiRecommendationId }
            : { aiRecommendationId: null }),
        },
      },
      tx,
    );
  });

  logger.info('decision recorded', {
    caseId: input.caseId,
    action: input.action,
    actorId: input.actorId,
  });
  return { id };
}

export async function addCaseNote(input: {
  caseId: string;
  actorId: string;
  body: string;
}): Promise<void> {
  const body = input.body.trim();
  if (body.length < 3) throw new ValidationError('A note needs at least three characters.');
  if (body.length > 2_000) throw new ValidationError('That note is too long.');

  const record = await db.case.findUnique({ where: { id: input.caseId }, select: { id: true } });
  if (!record) throw new NotFoundError('That case does not exist.');

  const at = new Date();
  await db.$transaction(async (tx) => {
    await tx.caseNote.create({
      data: {
        id: `cnt_${at.getTime().toString(36)}${Math.floor(Math.random() * 1_296).toString(36)}`,
        caseId: input.caseId,
        authorId: input.actorId,
        body,
        createdAt: at,
      },
    });

    await recordAuditEntry(
      {
        actorId: input.actorId,
        action: 'CASE_NOTE_ADDED',
        entityType: 'CASE',
        entityId: input.caseId,
        metadata: { length: body.length },
      },
      tx,
    );
  });
}

export async function setCaseStatus(input: {
  caseId: string;
  actorId: string;
  status: CaseStatus;
}): Promise<void> {
  const record = await db.case.findUnique({
    where: { id: input.caseId },
    select: { id: true, status: true },
  });
  if (!record) throw new NotFoundError('That case does not exist.');

  if (!canTransition(record.status, input.status)) {
    throw new ValidationError(`A case cannot move from ${record.status} to ${input.status}.`);
  }

  await db.$transaction(async (tx) => {
    await tx.case.update({ where: { id: input.caseId }, data: { status: input.status } });
    await recordAuditEntry(
      {
        actorId: input.actorId,
        action: 'CASE_STATUS_CHANGED',
        entityType: 'CASE',
        entityId: input.caseId,
        metadata: { from: record.status, to: input.status },
      },
      tx,
    );
  });
}

/**
 * False positives per rule (Phases.md Phase 8 task 7).
 *
 * Counted from the frozen bundles rather than from live signals, because the question is
 * "which rule's evidence did a human overturn", and the evidence that was overturned is
 * the evidence that was on screen. Rescoring must not rewrite this history.
 */
export async function falsePositiveCountsByRule(): Promise<FalsePositiveCount[]> {
  const bundles = await db.evidenceBundle.findMany({
    select: { snapshot: true, case: { select: { resolution: true } } },
  });

  const totals = new Map<string, { falsePositives: number; totalCases: number }>();

  for (const bundle of bundles) {
    const snapshot = bundle.snapshot as unknown as EvidencePack;
    const ruleIds = new Set((snapshot.computed?.topSignals ?? []).map((signal) => signal.ruleId));
    const isFalsePositive = bundle.case.resolution === 'FALSE_POSITIVE';

    for (const ruleId of ruleIds) {
      const entry = totals.get(ruleId) ?? { falsePositives: 0, totalCases: 0 };
      entry.totalCases += 1;
      if (isFalsePositive) entry.falsePositives += 1;
      totals.set(ruleId, entry);
    }
  }

  return [...totals.entries()]
    .map(([ruleId, counts]) => ({
      ruleId,
      ruleName: RULE_BY_ID.get(ruleId)?.name ?? ruleId,
      ...counts,
    }))
    .sort((a, b) => b.falsePositives - a.falsePositives || a.ruleId.localeCompare(b.ruleId));
}
