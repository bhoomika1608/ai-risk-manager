'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireRole } from '@/server/auth/guard';
import {
  addInvestigationNote,
  setInvestigationStatus,
} from '@/server/services/investigation.service';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import {
  INVESTIGATION_RESOLUTIONS,
  INVESTIGATION_STATUSES,
  SUBJECT_TYPES,
  type ActionState,
} from '@/types/investigation';

/**
 * Investigation mutations.
 *
 * Both begin with `requireRole('ANALYST')`: a viewer can read the whole workspace but
 * cannot write to it, and that is enforced here rather than by hiding the controls
 * (Rules.md §9). Middleware and the UI are not the authorization mechanism.
 */

const subjectSchema = {
  subjectType: z.enum(SUBJECT_TYPES),
  subjectId: z.string().min(1).max(128),
};

const noteSchema = z.object({
  ...subjectSchema,
  body: z.string().trim().min(3, 'A note needs at least three characters').max(2_000),
});

const statusSchema = z
  .object({
    ...subjectSchema,
    status: z.enum(INVESTIGATION_STATUSES),
    resolution: z.enum(INVESTIGATION_RESOLUTIONS).optional(),
  })
  .refine((value) => value.status !== 'RESOLVED' || value.resolution !== undefined, {
    message: 'Choose how this investigation was resolved',
    path: ['resolution'],
  });

function investigationPath(subjectType: string, subjectId: string): string {
  return `/investigations/${subjectType}/${subjectId}`;
}

export async function addNoteAction(_state: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const actor = await requireRole('ANALYST');
    const input = noteSchema.parse({
      subjectType: formData.get('subjectType'),
      subjectId: formData.get('subjectId'),
      body: formData.get('body'),
    });

    await addInvestigationNote({ ...input, actorId: actor.id });
    revalidatePath(investigationPath(input.subjectType, input.subjectId));
    return { error: null, ok: true };
  } catch (error) {
    return toActionState(error, 'add note');
  }
}

export async function setStatusAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const actor = await requireRole('ANALYST');
    const resolution = formData.get('resolution');
    const input = statusSchema.parse({
      subjectType: formData.get('subjectType'),
      subjectId: formData.get('subjectId'),
      status: formData.get('status'),
      resolution: resolution === null || resolution === '' ? undefined : resolution,
    });

    await setInvestigationStatus({
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      actorId: actor.id,
      status: input.status,
      ...(input.resolution ? { resolution: input.resolution } : {}),
    });

    revalidatePath(investigationPath(input.subjectType, input.subjectId));
    return { error: null, ok: true };
  } catch (error) {
    return toActionState(error, 'change status');
  }
}

/** Typed codes to the client; the detail stays in the server log (Rules.md §5). */
function toActionState(error: unknown, attempted: string): ActionState {
  if (error instanceof z.ZodError) {
    return { error: error.issues[0]?.message ?? 'Those values are not valid.', ok: false };
  }

  logger.warn(`investigation action failed: ${attempted}`, { error });

  if (isAppError(error)) {
    return { error: error.publicMessage, ok: false };
  }
  return { error: toPublicError(error).message, ok: false };
}
