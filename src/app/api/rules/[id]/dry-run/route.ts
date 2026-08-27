import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/server/auth/guard';
import { dryRunRule } from '@/server/services/rule-governance.service';
import { enforceRateLimit } from '@/lib/rate-limit';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  params: z.record(z.string(), z.number()),
  enabled: z.boolean().optional(),
});

/**
 * The impact preview (MANAGER only).
 *
 * Rate-limited because it re-evaluates a rule across the window and is the most expensive
 * read in the product. It writes nothing — no score, no signal, not even the rule's own
 * params — so a manager can try a threshold before committing to it.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const actor = await requireRole('MANAGER');
    enforceRateLimit(`rules:dry-run:${actor.id}`, 10);

    const { id } = await context.params;
    const body = bodySchema.parse(await request.json().catch(() => ({})));

    const result = await dryRunRule({
      ruleId: id,
      params: body.params,
      ...(body.enabled === undefined ? {} : { enabled: body.enabled }),
    });

    return NextResponse.json({ data: result });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_FAILED', message: 'Those parameters are not valid.' } },
        { status: 400 },
      );
    }
    logger.warn('rule dry-run failed', { error });
    const body = toPublicError(error);
    return NextResponse.json(
      { error: body },
      { status: isAppError(error) ? error.httpStatus : 500 },
    );
  }
}
