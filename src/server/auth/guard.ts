import 'server-only';
import { auth } from './config';
import { ForbiddenError, UnauthenticatedError } from '@/lib/errors';
import { roleSatisfies } from '@/lib/roles';
import type { Role } from '@/types';

/**
 * Authorization (Architecture.md §10).
 *
 * Every server entry point calls one of these. Middleware also checks the session, but
 * that is defence in depth — it is not the authorization mechanism, and a loader that
 * relies on it alone is a defect (Rules.md §9).
 */

export interface Actor {
  id: string;
  role: Role;
  name: string;
  email: string;
}

export async function currentActor(): Promise<Actor | null> {
  const session = await auth();
  if (!session?.user?.id) return null;

  return {
    id: session.user.id,
    role: session.user.role,
    name: session.user.name ?? 'Unknown',
    email: session.user.email ?? '',
  };
}

export async function requireSession(): Promise<Actor> {
  const actor = await currentActor();
  if (!actor) throw new UnauthenticatedError('No authenticated session');
  return actor;
}

export async function requireRole(required: Role): Promise<Actor> {
  const actor = await requireSession();
  if (!roleSatisfies(actor.role, required)) {
    throw new ForbiddenError(`Role ${actor.role} does not satisfy ${required}`);
  }
  return actor;
}
