import { NextResponse } from 'next/server';
import { signOut } from '@/server/auth/config';
import { requireSession } from '@/server/auth/guard';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';

/**
 * Ends the session.
 *
 * A route handler rather than a form-submitting server action: the CSP sets
 * `form-action 'self'`, and Chrome applies that directive to the redirect a form
 * submission produces, blocking it even same-origin. A `fetch` is not a form submission,
 * so the header keeps its protection and the sign-out still works.
 */
export async function POST(): Promise<NextResponse> {
  const actor = await requireSession();
  await signOut({ redirect: false });
  logger.info('session ended', { userId: actor.id });
  return new NextResponse(null, { status: 204 });
}
