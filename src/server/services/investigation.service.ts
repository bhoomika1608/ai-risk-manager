import 'server-only';
import type { EntityType } from '@prisma/client';
import { db } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import { canTransition, requiresResolution } from '@/domain/investigation/workflow';
import { recordAuditEntry } from './audit.service';
import type {
  InvestigationResolution,
  InvestigationStatus,
  SubjectType,
} from '@/types/investigation';

/**
 * Investigation lifecycle (PRD §6.5).
 *
 * Two properties this module exists to guarantee:
 *
 *  - **Notes are append-only.** There is no update and no delete here, and nothing else
 *    writes to `InvestigationNote`. A correction is another note (Rules.md §16.7).
 *  - **Every change is audited in the same transaction as the change itself.** A status
 *    change that committed without its audit entry would be worse than one that failed.
 */

const NOTE_MIN_LENGTH = 3;
const NOTE_MAX_LENGTH = 2_000;

/** The record is created on first use, so reading a workspace never writes. */
async function ensureInvestigation(
  subjectType: SubjectType,
  subjectId: string,
  actorId: string,
  tx: Parameters<Parameters<typeof db.$transaction>[0]>[0],
): Promise<{ id: string; created: boolean }> {
  const existing = await tx.investigation.findUnique({
    where: { subjectType_subjectId: { subjectType, subjectId } },
    select: { id: true },
  });
  if (existing) return { id: existing.id, created: false };

  const created = await tx.investigation.create({
    data: {
      id: `inv_${subjectId}`,
      subjectType: subjectType satisfies EntityType,
      subjectId,
      status: 'NEW',
      openedById: actorId,
      createdAt: new Date(),
    },
    select: { id: true },
  });

  await recordAuditEntry(
    {
      actorId,
      action: 'INVESTIGATION_OPENED',
      entityType: 'INVESTIGATION',
      entityId: created.id,
      metadata: { subjectType, subjectId },
    },
    tx,
  );

  return { id: created.id, created: true };
}

export interface AddNoteInput {
  subjectType: SubjectType;
  subjectId: string;
  actorId: string;
  body: string;
}

export async function addInvestigationNote(input: AddNoteInput): Promise<void> {
  const body = input.body.trim();
  if (body.length < NOTE_MIN_LENGTH) {
    throw new ValidationError(`Note shorter than ${NOTE_MIN_LENGTH} characters`);
  }
  if (body.length > NOTE_MAX_LENGTH) {
    throw new ValidationError(`Note longer than ${NOTE_MAX_LENGTH} characters`);
  }

  await db.$transaction(async (tx) => {
    const investigation = await ensureInvestigation(
      input.subjectType,
      input.subjectId,
      input.actorId,
      tx,
    );

    const note = await tx.investigationNote.create({
      data: {
        id: `nte_${Date.now().toString(36)}${Math.floor(performance.now() % 1_000).toString(36)}`,
        investigationId: investigation.id,
        authorId: input.actorId,
        body,
        createdAt: new Date(),
      },
      select: { id: true },
    });

    await recordAuditEntry(
      {
        actorId: input.actorId,
        action: 'INVESTIGATION_NOTE_ADDED',
        entityType: 'INVESTIGATION',
        entityId: investigation.id,
        metadata: { noteId: note.id, subjectType: input.subjectType, subjectId: input.subjectId },
      },
      tx,
    );
  });
}

export interface SetStatusInput {
  subjectType: SubjectType;
  subjectId: string;
  actorId: string;
  status: InvestigationStatus;
  resolution?: InvestigationResolution;
}

export async function setInvestigationStatus(input: SetStatusInput): Promise<void> {
  if (requiresResolution(input.status) && !input.resolution) {
    throw new ValidationError('Resolving an investigation requires a resolution');
  }
  if (!requiresResolution(input.status) && input.resolution) {
    throw new ValidationError('Only a resolved investigation carries a resolution');
  }

  await db.$transaction(async (tx) => {
    const investigation = await ensureInvestigation(
      input.subjectType,
      input.subjectId,
      input.actorId,
      tx,
    );

    const current = await tx.investigation.findUniqueOrThrow({
      where: { id: investigation.id },
      select: { status: true },
    });

    if (current.status === input.status) return;
    if (!canTransition(current.status, input.status)) {
      throw new ValidationError(
        `Cannot move an investigation from ${current.status} to ${input.status}`,
      );
    }

    await tx.investigation.update({
      where: { id: investigation.id },
      data: {
        status: input.status,
        // Cleared on any move away from resolved, so a reopened investigation never
        // carries a stale outcome.
        resolution: input.status === 'RESOLVED' ? (input.resolution ?? null) : null,
      },
    });

    await recordAuditEntry(
      {
        actorId: input.actorId,
        action: 'INVESTIGATION_STATUS_CHANGED',
        entityType: 'INVESTIGATION',
        entityId: investigation.id,
        metadata: {
          from: current.status,
          to: input.status,
          resolution: input.resolution ?? null,
          subjectType: input.subjectType,
          subjectId: input.subjectId,
        },
      },
      tx,
    );
  });
}
