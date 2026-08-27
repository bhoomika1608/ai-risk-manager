import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/server/auth/guard';
import { buildEvidencePack } from '@/server/services/evidence.service';
import { synthesizeInvestigation } from '@/ai/investigate';
import { isAiEnabled } from '@/ai/client';
import { enforceRateLimit } from '@/lib/rate-limit';
import { env } from '@/lib/env';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  subjectType: z.enum(['TRANSACTION', 'CUSTOMER', 'DEVICE']),
  subjectId: z.string().min(1).max(64),
  window: z.enum(['24h', '7d', '30d']).default('30d'),
  refresh: z.boolean().default(false),
});

/**
 * Investigation synthesis (Architecture.md §11).
 *
 * Same order as every other AI route — session, role, rate limit, pack — and the same
 * refusal to dress a failure up as output.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const actor = await requireRole('ANALYST');
    enforceRateLimit(`ai:investigate:${actor.id}`, env.RATE_LIMIT_AI_PER_MIN);

    if (!isAiEnabled()) {
      return NextResponse.json(
        {
          error: {
            code: 'AI_UNAVAILABLE',
            message: 'AI analysis is switched off for this deployment.',
          },
        },
        { status: 503 },
      );
    }

    const body = bodySchema.parse(await request.json().catch(() => ({})));
    const pack = await buildEvidencePack({
      scopeType: body.subjectType,
      scopeId: body.subjectId,
      window: body.window,
    });

    if (!pack) {
      return NextResponse.json(
        {
          error: { code: 'NOT_FOUND', message: 'There is no activity here to investigate.' },
        },
        { status: 404 },
      );
    }

    const result = await synthesizeInvestigation(pack, { allowCache: !body.refresh });
    return NextResponse.json({ data: result });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_FAILED', message: 'That request is not valid.' } },
        { status: 400 },
      );
    }
    logger.warn('ai investigate request failed', { error });
    const body = toPublicError(error);
    return NextResponse.json(
      { error: body },
      { status: isAppError(error) ? error.httpStatus : 500 },
    );
  }
}
