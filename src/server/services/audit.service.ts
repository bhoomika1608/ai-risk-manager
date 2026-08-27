import 'server-only';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { logger } from '@/lib/logger';

/**
 * The audit trail (Architecture.md §13, Rules.md §16.7).
 *
 * Append-only by construction: this module exposes no update or delete, and nothing else
 * in the codebase writes to `AuditLog`. A correction is a new entry, never an edit.
 *
 * Writes accept an optional transaction client so an audit entry and the change it
 * records commit together — an audited action that succeeded without its audit entry
 * would be worse than one that failed outright.
 */

export const AUDIT_ACTIONS = [
  'INVESTIGATION_NOTE_ADDED',
  'INVESTIGATION_STATUS_CHANGED',
  'INVESTIGATION_OPENED',
  'ALERT_ASSIGNED',
  'CASE_CREATED',
  'CASE_NOTE_ADDED',
  'CASE_STATUS_CHANGED',
  'CASE_ASSIGNED',
  'DECISION_RECORDED',
  'RULE_UPDATED',
  'DEMO_RESET',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditEntryInput {
  actorId: string;
  action: AuditAction;
  entityType: string;
  entityId: string;
  metadata?: Prisma.InputJsonValue;
}

type Client = Pick<Prisma.TransactionClient, 'auditLog'>;

let sequence = 0;

/** Ids are unique per row; the timestamp alone is not, under concurrent writes. */
function auditId(): string {
  sequence = (sequence + 1) % 1_000_000;
  return `aud_${Date.now().toString(36)}${sequence.toString(36).padStart(4, '0')}`;
}

export async function recordAuditEntry(input: AuditEntryInput, client: Client = db): Promise<void> {
  await client.auditLog.create({
    data: {
      id: auditId(),
      actorId: input.actorId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      metadata: input.metadata ?? {},
      createdAt: new Date(),
    },
  });

  logger.info('audit entry recorded', {
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    actorId: input.actorId,
  });
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  metadata: unknown;
}

/** Read-only view of what happened to one entity, newest first. */
export async function listAuditTrail(
  entityType: string,
  entityId: string,
  limit = 50,
): Promise<AuditEntry[]> {
  const rows = await db.auditLog.findMany({
    where: { entityType, entityId },
    orderBy: { createdAt: 'desc' },
    take: Math.min(Math.max(1, limit), 200),
    select: {
      id: true,
      actorId: true,
      action: true,
      entityType: true,
      entityId: true,
      metadata: true,
      createdAt: true,
      actor: { select: { name: true } },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    actorId: row.actorId,
    actorName: row.actor?.name ?? null,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    createdAt: row.createdAt.toISOString(),
    metadata: row.metadata,
  }));
}
