import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/server/auth/guard';
import { buildEvidencePack } from '@/server/services/evidence.service';
import { explainTransactionRisk } from '@/ai/explain';
import { isAiEnabled } from '@/ai/client';
import { enforceRateLimit } from '@/lib/rate-limit';
import { env } from '@/lib/env';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  transactionId: z.string().min(1).max(128),
  refresh: z.boolean().default(false),
});

/** Explains one payment's score (Architecture.md §11). */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const actor = await requireRole('VIEWER');
    enforceRateLimit(`ai:explain:${actor.id}`, env.RATE_LIMIT_AI_PER_MIN);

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
      scopeType: 'TRANSACTION',
      scopeId: body.transactionId,
    });

    if (!pack) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: 'That payment could not be found.' } },
        { status: 404 },
      );
    }

    const result = await explainTransactionRisk(pack, { allowCache: !body.refresh });
    return NextResponse.json({ data: result });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_FAILED', message: 'That request is not valid.' } },
        { status: 400 },
      );
    }

    logger.warn('ai explain request failed', { error });
    const body = toPublicError(error);
    return NextResponse.json(
      { error: body },
      { status: isAppError(error) ? error.httpStatus : 500 },
    );
  }
}
