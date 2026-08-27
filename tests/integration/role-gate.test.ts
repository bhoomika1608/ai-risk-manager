import { describe, expect, it, vi } from 'vitest';
import { ForbiddenError, UnauthenticatedError } from '@/lib/errors';
import type { Role } from '@/types';

/**
 * The server-side role gate.
 *
 * Phase 3 acceptance requires that a viewer cannot reach a write path, verified on the
 * server rather than by the absence of a button. These drive `requireRole` directly with
 * a stubbed session, so they assert the gate itself rather than any screen that uses it.
 */

/** What the guard reads off a session. The real one carries more that it ignores. */
interface StubSession {
  user?: { id: string; role: Role; name: string; email: string };
}

const session = vi.hoisted(() => ({
  current: null as { user?: { id: string; role: string; name: string; email: string } } | null,
}));

vi.mock('@/server/auth/config', () => ({
  auth: vi.fn(async () => session.current),
  signIn: vi.fn(),
  signOut: vi.fn(),
  handlers: {},
}));

const { requireRole, requireSession, currentActor } = await import('@/server/auth/guard');

function signedInAs(role: Role): void {
  const stub: StubSession = {
    user: { id: `usr_${role.toLowerCase()}`, role, name: role, email: `${role}@demo.test` },
  };
  session.current = stub;
}

describe('requireRole', () => {
  it('refuses every role when there is no session', async () => {
    session.current = null;
    await expect(requireSession()).rejects.toBeInstanceOf(UnauthenticatedError);
    await expect(requireRole('VIEWER')).rejects.toBeInstanceOf(UnauthenticatedError);
    expect(await currentActor()).toBeNull();
  });

  it('lets a viewer read but refuses both write levels', async () => {
    signedInAs('VIEWER');
    await expect(requireRole('VIEWER')).resolves.toMatchObject({ role: 'VIEWER' });
    await expect(requireRole('ANALYST')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(requireRole('MANAGER')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('lets an analyst investigate but not administer', async () => {
    signedInAs('ANALYST');
    await expect(requireRole('VIEWER')).resolves.toMatchObject({ role: 'ANALYST' });
    await expect(requireRole('ANALYST')).resolves.toMatchObject({ role: 'ANALYST' });
    await expect(requireRole('MANAGER')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('lets a manager do everything', async () => {
    signedInAs('MANAGER');
    for (const required of ['VIEWER', 'ANALYST', 'MANAGER'] as const) {
      await expect(requireRole(required)).resolves.toMatchObject({ role: 'MANAGER' });
    }
  });

  it('reports a refusal as Forbidden, not as a missing record', async () => {
    signedInAs('VIEWER');
    // The client must be told it lacks permission, never that the thing does not exist.
    await expect(requireRole('MANAGER')).rejects.toMatchObject({
      code: 'FORBIDDEN',
      httpStatus: 403,
    });
  });

  it('never leaks the role requirement into the user-facing message', async () => {
    signedInAs('VIEWER');
    const error = await requireRole('MANAGER').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ForbiddenError);
    if (error instanceof ForbiddenError) {
      expect(error.publicMessage).not.toContain('MANAGER');
    }
  });
});

describe('transaction loaders are gated', () => {
  it('refuses to list or read a transaction without a session', async () => {
    session.current = null;
    const { listTransactions, getTransactionDetail } =
      await import('@/server/queries/transactions');

    await expect(listTransactions()).rejects.toBeInstanceOf(UnauthenticatedError);
    await expect(getTransactionDetail('txn_1581e0')).rejects.toBeInstanceOf(UnauthenticatedError);
  });
});
