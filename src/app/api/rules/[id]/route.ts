import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/server/auth/guard';
import { updateRule } from '@/server/services/rule-governance.service';
import { getRuleDetail } from '@/server/queries/rules';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  weight: z.number().min(0).max(100).optional(),
  params: z.record(z.string(), z.number()).optional(),
  enabled: z.boolean().optional(),
  changeNote: z.string().trim().min(10).max(500),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const { id } = await context.params;
    return NextResponse.json({ data: await getRuleDetail(id) });
  } catch (error) {
    return failure(error, 'rule detail');
  }
}

/**
 * Tuning a rule (MANAGER only).
 *
 * The edit is versioned and audited, and it deliberately does **not** rescore anything.
 * A stored score states what the rules said when it was computed; rewriting the past to
 * match a new threshold would destroy the only record of why a decision was taken.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const actor = await requireRole('MANAGER');
    const { id } = await context.params;
    const body = patchSchema.parse(await request.json().catch(() => ({})));

    const result = await updateRule({
      ruleId: id,
      actorId: actor.id,
      changeNote: body.changeNote,
      ...(body.weight === undefined ? {} : { weight: body.weight }),
      ...(body.params === undefined ? {} : { params: body.params }),
      ...(body.enabled === undefined ? {} : { enabled: body.enabled }),
    });

    return NextResponse.json({ data: result });
  } catch (error) {
    return failure(error, 'rule update');
  }
}

function failure(error: unknown, attempted: string): NextResponse {
  if (error instanceof z.ZodError) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_FAILED', message: 'That change is not valid.' } },
      { status: 400 },
    );
  }
  logger.warn(`${attempted} failed`, { error });
  const body = toPublicError(error);
  return NextResponse.json({ error: body }, { status: isAppError(error) ? error.httpStatus : 500 });
}
