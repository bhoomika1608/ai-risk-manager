import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { requireRole } from '@/server/auth/guard';
import { recommendAction } from '@/ai/recommend';
import { isAiEnabled } from '@/ai/client';
import { enforceRateLimit } from '@/lib/rate-limit';
import { env } from '@/lib/env';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import type { EvidencePack } from '@/types/evidence';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  caseId: z.string().min(1).max(32),
  refresh: z.boolean().default(false),
});

/**
 * Case recommendation (Architecture.md §11).
 *
 * ANALYST, not VIEWER: a recommendation exists to be decided on, and someone who cannot
 * record a decision has no use for one. The generation reads the case's frozen bundle, so
 * the advice and the evidence on screen are the same evidence.
 *
 * This endpoint returns advice. Nothing downstream of it acts (Rules.md §0.3).
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const actor = await requireRole('ANALYST');
    enforceRateLimit(`ai:recommend:${actor.id}`, env.RATE_LIMIT_AI_PER_MIN);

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
    const record = await db.case.findUnique({
      where: { id: body.caseId },
      select: { reason: true, evidence: { select: { snapshot: true } } },
    });

    if (!record?.evidence) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: 'That case has no evidence bundle.' } },
        { status: 404 },
      );
    }

    const pack = record.evidence.snapshot as unknown as EvidencePack;
    const result = await recommendAction(pack, {
      caseId: body.caseId,
      reason: record.reason,
      allowCache: !body.refresh,
    });

    return NextResponse.json({ data: result });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_FAILED', message: 'That request is not valid.' } },
        { status: 400 },
      );
    }
    logger.warn('ai recommend request failed', { error });
    const body = toPublicError(error);
    return NextResponse.json(
      { error: body },
      { status: isAppError(error) ? error.httpStatus : 500 },
    );
  }
}
