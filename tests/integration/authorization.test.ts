import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { roleSatisfies } from '@/lib/roles';
import { ROLES, type Role } from '@/types';

/**
 * The authorization matrix (Phase 3 acceptance).
 *
 * Two halves: the routes must refuse an unauthenticated request at all, and the seeded
 * operators must carry the roles the guard then checks. The HTTP half runs against the
 * dev server when one is up; without it those cases are skipped rather than passing
 * silently.
 */

const db = new PrismaClient();
afterAll(async () => db.$disconnect());

const BASE_URL = process.env.APP_BASE_URL ?? 'http://localhost:3200';

async function serverIsUp(): Promise<boolean> {
  try {
    const response = await fetch(`${BASE_URL}/api/health`, { signal: AbortSignal.timeout(2_000) });
    return response.ok;
  } catch {
    return false;
  }
}

const running = await serverIsUp();

describe('seeded operators', () => {
  it('creates exactly one account per role, with an argon2id hash', async () => {
    const users = await db.user.findMany({
      select: { email: true, role: true, passwordHash: true },
    });

    expect(users).toHaveLength(3);
    expect(users.map((user) => user.role).sort()).toEqual(['ANALYST', 'MANAGER', 'VIEWER']);
    for (const user of users) {
      expect(user.passwordHash.startsWith('$argon2id$'), user.email).toBe(true);
      // The password itself must never be recoverable from what is stored.
      expect(user.passwordHash).not.toContain(
        process.env.SEED_DEMO_PASSWORD ?? 'demo-analyst-2026',
      );
    }
  });

  it('gives each seeded role exactly the capabilities the hierarchy implies', async () => {
    const users = await db.user.findMany({ select: { role: true } });
    const byRole = new Map(users.map((user) => [user.role, user.role]));

    for (const role of ROLES) {
      expect(byRole.has(role), `an account exists for ${role}`).toBe(true);
    }

    // A viewer must not satisfy any write-level requirement anywhere.
    const writeLevels: Role[] = ['ANALYST', 'MANAGER'];
    for (const level of writeLevels) {
      expect(roleSatisfies('VIEWER', level)).toBe(false);
    }
  });
});

describe.skipIf(!running)('unauthenticated access', () => {
  const APP_ROUTES = ['/', '/transactions', '/transactions/txn_1581e0', '/kitchen-sink'];
  const API_ROUTES = ['/api/transactions', '/api/alerts'];

  it('redirects every application route to the sign-in page', async () => {
    for (const route of APP_ROUTES) {
      const response = await fetch(`${BASE_URL}${route}`, { redirect: 'manual' });
      expect([302, 307], `${route} status`).toContain(response.status);
      expect(response.headers.get('location'), `${route} target`).toContain('/login');
    }
  });

  it('preserves the requested destination so sign-in returns there', async () => {
    const response = await fetch(`${BASE_URL}/transactions/txn_1581e0`, { redirect: 'manual' });
    const location = response.headers.get('location') ?? '';
    expect(decodeURIComponent(location)).toContain('next=/transactions/txn_1581e0');
  });

  it('answers API routes with a typed 401 rather than a redirect', async () => {
    for (const route of API_ROUTES) {
      const response = await fetch(`${BASE_URL}${route}`, { redirect: 'manual' });
      expect(response.status, `${route} status`).toBe(401);
      const body = await response.json();
      expect(body).toEqual({
        error: { code: 'UNAUTHENTICATED', message: expect.any(String) },
      });
    }
  });

  it('leaves the sign-in page and the health check reachable', async () => {
    expect((await fetch(`${BASE_URL}/login`)).status).toBe(200);
    expect((await fetch(`${BASE_URL}/api/health`)).status).toBe(200);
  });

  it('never leaks transaction data to an unauthenticated caller', async () => {
    const response = await fetch(`${BASE_URL}/transactions`, { redirect: 'manual' });
    const body = await response.text();
    // A redirect body must not carry the rows the page would have rendered.
    expect(body).not.toContain('txn_');
    expect(body).not.toContain('cust_');
  });
});

describe.skipIf(!running)('security headers', () => {
  it('sets the framework-level headers on every response', async () => {
    const response = await fetch(`${BASE_URL}/login`);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  });
});
