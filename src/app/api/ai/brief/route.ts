import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/server/auth/guard';
import { buildEvidencePack } from '@/server/services/evidence.service';
import { generateRiskBrief } from '@/ai/brief';
import { isAiEnabled } from '@/ai/client';
import { enforceRateLimit } from '@/lib/rate-limit';
import { env } from '@/lib/env';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  window: z.enum(['24h', '7d', '30d']).default('7d'),
  refresh: z.boolean().default(false),
});

/**
 * The portfolio risk brief (Architecture.md §11).
 *
 * Session, role, rate limit, then the pack — in that order (Rules.md §5). Failures are
 * returned as typed codes so the panel can render the right state; nothing here ever
 * substitutes generated-looking text for a failure (Rules.md §7.11).
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const actor = await requireRole('VIEWER');
    enforceRateLimit(`ai:brief:${actor.id}`, env.RATE_LIMIT_AI_PER_MIN);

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
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: body.window });

    if (!pack) {
      return NextResponse.json(
        {
          error: { code: 'NOT_FOUND', message: 'There is no activity in this window to analyse.' },
        },
        { status: 404 },
      );
    }

    const result = await generateRiskBrief(pack, { allowCache: !body.refresh });
    return NextResponse.json({ data: result });
  } catch (error) {
    return errorResponse(error, 'brief');
  }
}

function errorResponse(error: unknown, kind: string): NextResponse {
  if (error instanceof z.ZodError) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_FAILED', message: 'That request is not valid.' } },
      { status: 400 },
    );
  }

  logger.warn(`ai ${kind} request failed`, { error });
  const body = toPublicError(error);
  return NextResponse.json({ error: body }, { status: isAppError(error) ? error.httpStatus : 500 });
}
