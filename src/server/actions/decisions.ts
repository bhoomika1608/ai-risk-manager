'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireRole } from '@/server/auth/guard';
import { recordDecision } from '@/server/services/case.service';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import {
  DECISION_ACTIONS,
  RATIONALE_MAX_LENGTH,
  RATIONALE_MIN_LENGTH,
  requiresRationale,
} from '@/domain/case/workflow';
import type { ActionState } from '@/types/investigation';

/**
 * Recording a decision (Architecture.md §12, PRD §6.7).
 *
 * This is the action the whole product exists to reach, and it is deliberately the
 * plainest module in the codebase: validate, check the role, write one immutable row,
 * revalidate. It does not call out to anything, and it must never grow the ability to —
 * a recommendation is advice, and acting on it stays a human act performed elsewhere
 * (Rules.md §0.3).
 */

const decisionSchema = z
  .object({
    caseId: z.string().min(1).max(32),
    action: z.enum(DECISION_ACTIONS),
    rationale: z.string().trim().max(RATIONALE_MAX_LENGTH),
    aiRecommendationId: z.string().min(1).max(64).optional(),
  })
  .refine(
    (value) => !requiresRationale(value.action) || value.rationale.length >= RATIONALE_MIN_LENGTH,
    {
      message: `Say why in at least ${RATIONALE_MIN_LENGTH} characters — this is what a reviewer will read`,
      path: ['rationale'],
    },
  );

export async function recordDecisionAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    // ANALYST or above. A viewer reaching this by any route is refused here, not in the UI.
    const actor = await requireRole('ANALYST');
    const recommendationId = formData.get('aiRecommendationId');
    const input = decisionSchema.parse({
      caseId: formData.get('caseId'),
      action: formData.get('action'),
      rationale: formData.get('rationale') ?? '',
      aiRecommendationId:
        recommendationId === null || recommendationId === '' ? undefined : recommendationId,
    });

    await recordDecision({
      caseId: input.caseId,
      action: input.action,
      rationale: input.rationale,
      actorId: actor.id,
      ...(input.aiRecommendationId ? { aiRecommendationId: input.aiRecommendationId } : {}),
    });

    revalidatePath(`/cases/${input.caseId}`);
    revalidatePath('/cases');
    return { error: null, ok: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { error: error.issues[0]?.message ?? 'That decision is not valid.', ok: false };
    }

    logger.warn('decision action failed', { error });

    if (isAppError(error)) {
      return { error: error.publicMessage, ok: false };
    }
    return { error: toPublicError(error).message, ok: false };
  }
}
