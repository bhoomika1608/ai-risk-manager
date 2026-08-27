'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireRole } from '@/server/auth/guard';
import { updateRule } from '@/server/services/rule-governance.service';
import { ValidationError, isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import type { ActionState } from '@/types/investigation';

/**
 * Rule tuning from the editor form.
 *
 * `requireRole('MANAGER')` rather than ANALYST: changing a threshold changes what the
 * product will flag for everyone, which is a different kind of authority from deciding one
 * case. The change note is required here, at the boundary, so its message reaches the
 * operator rather than being flattened into a generic validation error.
 */

const editSchema = z.object({
  ruleId: z.string().min(1).max(64),
  weight: z.coerce.number().min(0, 'A weight cannot be negative').max(100),
  enabled: z.boolean(),
  params: z.record(z.string(), z.number()),
  changeNote: z
    .string()
    .trim()
    .min(10, 'Say why this is changing, in at least ten characters')
    .max(500),
});

export async function updateRuleAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const actor = await requireRole('MANAGER');

    // Params arrive as one JSON field so the form stays generic across fourteen rules
    // with different parameter names.
    const rawParams = formData.get('params');
    const params = parseParams(typeof rawParams === 'string' ? rawParams : '{}');

    const input = editSchema.parse({
      ruleId: formData.get('ruleId'),
      weight: formData.get('weight'),
      enabled: formData.get('enabled') === 'on' || formData.get('enabled') === 'true',
      params,
      changeNote: formData.get('changeNote'),
    });

    await updateRule({
      ruleId: input.ruleId,
      actorId: actor.id,
      changeNote: input.changeNote,
      weight: input.weight,
      enabled: input.enabled,
      params: input.params,
    });

    revalidatePath('/rules');
    return { error: null, ok: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { error: error.issues[0]?.message ?? 'That change is not valid.', ok: false };
    }

    logger.warn('rule update action failed', { error });

    // Validation messages from the service name the offending parameter, which is exactly
    // what an operator needs to fix it. Every other AppError falls back to its public copy,
    // so nothing internal reaches the client (Rules.md §5).
    if (error instanceof ValidationError) {
      return { error: error.message, ok: false };
    }
    if (isAppError(error)) {
      return { error: error.publicMessage, ok: false };
    }
    return { error: toPublicError(error).message, ok: false };
  }
}

function parseParams(raw: string): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};

    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const numeric = typeof value === 'string' ? Number(value) : value;
      if (typeof numeric === 'number' && Number.isFinite(numeric)) out[key] = numeric;
    }
    return out;
  } catch {
    return {};
  }
}
