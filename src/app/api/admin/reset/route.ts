import { NextResponse } from 'next/server';
import { requireRole } from '@/server/auth/guard';
import { resetDemoState } from '@/server/services/demo.service';
import { enforceRateLimit } from '@/lib/rate-limit';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Demo reset (MANAGER only).
 *
 * Destructive and deliberately unpaged: there is one caller, the admin page, and it
 * confirms first. Rate-limited so a stuck client cannot loop it.
 */
export async function POST(): Promise<NextResponse> {
  try {
    const actor = await requireRole('MANAGER');
    enforceRateLimit(`admin:reset:${actor.id}`, 5);

    const result = await resetDemoState(actor.id);
    return NextResponse.json({ data: result });
  } catch (error) {
    logger.warn('demo reset failed', { error });
    const body = toPublicError(error);
    return NextResponse.json(
      { error: body },
      { status: isAppError(error) ? error.httpStatus : 500 },
    );
  }
}
