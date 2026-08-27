import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every request boundary carries an authorization check (Rules.md §9, Phase 10 task 1).
 *
 * The runtime matrix in `authz-matrix.test.ts` proves the guards behave. This proves there
 * is no boundary *without* one — a route added next month that nobody thought to put in
 * the matrix fails here instead of shipping open.
 *
 * The check is deliberately structural rather than behavioural: guards live either in the
 * route/action itself or in the query module it calls, and both are accepted. Services are
 * out of scope by design — they are called from offline tooling that has no session, and
 * pushing a session check into one is what breaks `pnpm risk:recompute` and `pnpm ai:warm`.
 */

/**
 * Paths are normalised to forward slashes because every comparison below is against a
 * `src/...` literal. `join` returns backslashes on Windows, which would make this suite
 * fail on a Windows checkout while passing everywhere else — the worst kind of failure,
 * since it looks like a real finding.
 */
function filesUnder(dir: string, match: RegExp, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry).replaceAll('\\', '/');
    if (statSync(path).isDirectory()) filesUnder(path, match, out);
    else if (match.test(entry)) out.push(path);
  }
  return out;
}

const read = (path: string) => readFileSync(path, 'utf8');

/** Routes that are public by design, each for a stated reason. */
const PUBLIC_ROUTES = new Map([
  ['src/app/api/health/route.ts', 'liveness probe: no data, used by the container platform'],
  ['src/app/api/auth/[...nextauth]/route.ts', 'the sign-in endpoint itself'],
  ['src/app/api/session/sign-out/route.ts', 'ending a session must work without one'],
]);

const GUARD = /requireRole\(|currentActor\(/;

describe('every API route', () => {
  const routes = filesUnder('src/app/api', /^route\.ts$/);

  it('is either guarded or listed as public with a reason', () => {
    expect(routes.length).toBeGreaterThan(10);

    for (const route of routes) {
      const source = read(route);
      const guardedHere = GUARD.test(source);

      // A route may delegate its check to the query module it calls — the established
      // pattern, since that is where the data is actually read.
      const delegates = /@\/server\/queries\//.test(source);
      const isPublic = PUBLIC_ROUTES.has(route);

      expect({ route, ok: guardedHere || delegates || isPublic }).toEqual({ route, ok: true });
    }
  });

  it('has no public route that reads customer data', () => {
    for (const [route] of PUBLIC_ROUTES) {
      const source = read(route);
      expect({
        route,
        readsCustomers: /db\.(customer|transaction|alert|case)\./.test(source),
      }).toEqual({ route, readsCustomers: false });
    }
  });
});

describe('every query module', () => {
  it('checks a role before it reads', () => {
    const queries = filesUnder('src/server/queries', /\.ts$/);
    expect(queries.length).toBeGreaterThan(5);

    for (const query of queries) {
      const source = read(query);
      // A module with no exported read has nothing to guard.
      if (!/export async function/.test(source)) continue;
      expect({ query, guarded: GUARD.test(source) }).toEqual({ query, guarded: true });
    }
  });
});

describe('every server action', () => {
  const actions = filesUnder('src/server/actions', /\.ts$/).filter(
    // Signing in is the one action that cannot require a session.
    (file) => !file.endsWith('auth.ts'),
  );

  it("begins with a role check and doesn't trust the client for identity", () => {
    expect(actions.length).toBeGreaterThan(2);

    for (const action of actions) {
      const source = read(action);
      expect({ action, guarded: /requireRole\(/.test(source) }).toEqual({ action, guarded: true });

      // The actor comes from the session, never from the submitted form.
      expect({ action, trustsForm: /formData\.get\(['"]actorId['"]\)/.test(source) }).toEqual({
        action,
        trustsForm: false,
      });
    }
  });
});

describe('every route input', () => {
  it('is parsed with Zod rather than read straight off the request', () => {
    const routes = filesUnder('src/app/api', /^route\.ts$/).filter(
      (route) => !PUBLIC_ROUTES.has(route),
    );

    for (const route of routes) {
      const source = read(route);
      const takesInput =
        /request\.json\(\)|nextUrl\.searchParams|context\.params|\{ params \}/.test(source);
      if (!takesInput) continue;

      expect({ route, validated: /from 'zod'/.test(source) }).toEqual({ route, validated: true });
    }
  });
});
