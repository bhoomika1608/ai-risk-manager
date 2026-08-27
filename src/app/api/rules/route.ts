import { NextResponse } from 'next/server';
import { listRules } from '@/server/queries/rules';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The rule set as it stands, readable by anyone who can read the console (VIEWER). */
export async function GET(): Promise<NextResponse> {
  try {
    return NextResponse.json({ data: await listRules() });
  } catch (error) {
    logger.warn('rules request failed', { error });
    const body = toPublicError(error);
    return NextResponse.json(
      { error: body },
      { status: isAppError(error) ? error.httpStatus : 500 },
    );
  }
}
