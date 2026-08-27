'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireRole } from '@/server/auth/guard';
import { addCaseNote, createCase, setCaseStatus } from '@/server/services/case.service';
import { ConflictError, isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { CASE_STATUSES } from '@/domain/case/workflow';
import { SUBJECT_TYPES, type ActionState } from '@/types/investigation';
import { ALERT_SEVERITIES } from '@/types';

/**
 * Case mutations.
 *
 * Every one begins with `requireRole('ANALYST')`. A viewer can read a case end to end and
 * cannot write a word of it, and that is enforced here rather than by hiding buttons
 * (Rules.md §9).
 */

const promoteSchema = z.object({
  subjectType: z.enum(SUBJECT_TYPES),
  subjectId: z.string().min(1).max(128),
  severity: z.enum(ALERT_SEVERITIES),
  reason: z.string().trim().min(10, 'Say in a sentence why this needs a case').max(500),
  alertId: z.string().min(1).max(64).optional(),
});

export async function promoteToCaseAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let created: string | null = null;

  try {
    const actor = await requireRole('ANALYST');
    const alertId = formData.get('alertId');
    const input = promoteSchema.parse({
      subjectType: formData.get('subjectType'),
      subjectId: formData.get('subjectId'),
      severity: formData.get('severity'),
      reason: formData.get('reason'),
      alertId: alertId === null || alertId === '' ? undefined : alertId,
    });

    const record = await createCase({
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      severity: input.severity,
      reason: input.reason,
      actorId: actor.id,
      ...(input.alertId ? { alertId: input.alertId } : {}),
    });
    created = record.id;
  } catch (error) {
    return toActionState(error, 'promote to case');
  }

  // Outside the try: redirect throws by design, and catching it here would turn a
  // successful promotion into an error message.
  revalidatePath('/cases');
  redirect(`/cases/${created}`);
}

const noteSchema = z.object({
  caseId: z.string().min(1).max(32),
  body: z.string().trim().min(3, 'A note needs at least three characters').max(2_000),
});

export async function addCaseNoteAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const actor = await requireRole('ANALYST');
    const input = noteSchema.parse({
      caseId: formData.get('caseId'),
      body: formData.get('body'),
    });

    await addCaseNote({ ...input, actorId: actor.id });
    revalidatePath(`/cases/${input.caseId}`);
    return { error: null, ok: true };
  } catch (error) {
    return toActionState(error, 'add case note');
  }
}

const statusSchema = z.object({
  caseId: z.string().min(1).max(32),
  status: z.enum(CASE_STATUSES),
});

export async function setCaseStatusAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const actor = await requireRole('ANALYST');
    const input = statusSchema.parse({
      caseId: formData.get('caseId'),
      status: formData.get('status'),
    });

    await setCaseStatus({ ...input, actorId: actor.id });
    revalidatePath(`/cases/${input.caseId}`);
    return { error: null, ok: true };
  } catch (error) {
    return toActionState(error, 'change case status');
  }
}

/** Typed codes to the client; the detail stays in the server log (Rules.md §5). */
function toActionState(error: unknown, attempted: string): ActionState {
  if (error instanceof z.ZodError) {
    return { error: error.issues[0]?.message ?? 'Those values are not valid.', ok: false };
  }

  logger.warn(`case action failed: ${attempted}`, { error });

  if (error instanceof ConflictError) {
    // The generic conflict copy ("That record already exists") tells an analyst nothing
    // about what to do next; there is exactly one way to hit this, so name it.
    return { error: 'This subject already has an open case.', ok: false };
  }
  if (isAppError(error)) {
    return { error: error.publicMessage, ok: false };
  }
  return { error: toPublicError(error).message, ok: false };
}
