import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, UnauthenticatedError } from '@/lib/errors';
import { ROLES, type Role } from '@/types';
import { RULES } from '@/domain/risk-engine/registry';

/**
 * The authorization matrix (Phases.md Phase 10 task 2): three roles × every guarded
 * entry point, plus the unauthenticated case.
 *
 * Written against the boundaries that actually enforce — the query functions and the
 * server actions — rather than against HTTP, so it runs without a server and cannot pass
 * because a route happened not to be exercised. The HTTP half lives in the e2e suite,
 * where real cookies exist.
 *
 * Every entry point in the product appears here exactly once. A new guarded surface that
 * is not added to this table is the thing this test is meant to make obvious.
 *
 * Services (`graph.service`, `case.service`, `scoring.service`, `rule-governance.service`)
 * deliberately carry no guard of their own: they are called both from request paths, which
 * guard, and from offline tooling that has no session. Pushing a session check down into a
 * shared service is what breaks `pnpm risk:recompute` and `pnpm ai:warm`. The guard belongs
 * at the boundary, and `no-unguarded-reads.test.ts` is what checks every boundary has one.
 */

const session = vi.hoisted(() => ({
  current: null as { user?: { id: string; role: string; name: string; email: string } } | null,
}));

// Server actions call `revalidatePath`, which needs a Next request context that does not
// exist in a test process. Stubbing it keeps the failure under test authorization rather
// than the harness.
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

vi.mock('@/server/auth/config', () => ({
  auth: vi.fn(async () => session.current),
  signIn: vi.fn(),
  signOut: vi.fn(),
  handlers: {},
}));

const alerts = await import('@/server/queries/alerts');
const portfolio = await import('@/server/queries/portfolio');
const investigationQ = await import('@/server/queries/investigation');
const customers = await import('@/server/queries/customers');
const transactions = await import('@/server/queries/transactions');
const cases = await import('@/server/queries/cases');
const rules = await import('@/server/queries/rules');
const trends = await import('@/server/queries/trends');
const network = await import('@/server/queries/network');
const tools = await import('@/ai/tools/handlers');

const investigationActions = await import('@/server/actions/investigation');
const caseActions = await import('@/server/actions/cases');
const decisionActions = await import('@/server/actions/decisions');
const ruleActions = await import('@/server/actions/rules');

const db = new PrismaClient();

/**
 * The write half of the matrix genuinely writes — that is the only honest way to prove a
 * role is allowed through. Everything it creates is removed here so the suite is
 * repeatable; nothing in `src/` can delete a case, a note or an audit entry.
 */
afterAll(async () => {
  const definition = RULES.find((rule) => rule.id === 'VEL_BURST_10M');
  if (definition) {
    await db.rule.update({
      where: { id: definition.id },
      data: {
        weight: definition.weight,
        params: definition.params,
        enabled: true,
        version: 1,
        updatedBy: null,
      },
    });
  }

  await db.auditLog.deleteMany({
    where: { entityType: { in: ['RULE', 'CASE', 'INVESTIGATION', 'ALERT'] } },
  });
  await db.case.deleteMany({});
  await db.investigation.deleteMany({});
  await db.alert.updateMany({ data: { assigneeId: null } });
  await db.$disconnect();
});

let ids: Record<Role, string>;
let txnId = '';
let customerId = '';
let alertId = '';

beforeAll(async () => {
  const users = await db.user.findMany({ select: { id: true, role: true } });
  ids = Object.fromEntries(users.map((user) => [user.role, user.id])) as Record<Role, string>;

  const [txn, alert] = await Promise.all([
    db.transaction.findFirstOrThrow({ select: { id: true, customerId: true } }),
    db.alert.findFirstOrThrow({ select: { id: true } }),
  ]);
  txnId = txn.id;
  customerId = txn.customerId;
  alertId = alert.id;
});

function signedInAs(role: Role | null): void {
  session.current =
    role === null
      ? null
      : { user: { id: ids[role], role, name: role, email: `${role}@demo.test` } };
}

interface Entry {
  name: string;
  /** The least privileged role that may do this. */
  minRole: Role;
  run: () => Promise<unknown>;
}

/**
 * Server actions return a typed `ActionState` rather than throwing, so refusal is
 * expressed as `ok: false`. This converts a *role* refusal back into a throw, and every
 * other failure into a plain error — collapsing the two would let a validation slip or a
 * missing record masquerade as an authorization pass, which is exactly the mistake this
 * suite exists to catch.
 */
const REFUSAL_COPY = new Set([
  new ForbiddenError('x').publicMessage,
  new UnauthenticatedError('x').publicMessage,
]);

function asThrowing(run: () => Promise<{ ok: boolean; error: string | null }>) {
  return async () => {
    const state = await run();
    if (state.ok) return state;
    if (state.error !== null && REFUSAL_COPY.has(state.error)) {
      throw new ForbiddenError(state.error);
    }
    throw new Error(state.error ?? 'failed for a reason unrelated to authorization');
  };
}

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

const READS: Entry[] = [
  { name: 'listAlerts', minRole: 'VIEWER', run: () => alerts.listAlerts() },
  { name: 'getAlertDetail', minRole: 'VIEWER', run: () => alerts.getAlertDetail(alertId) },
  {
    name: 'getPortfolioOverview',
    minRole: 'VIEWER',
    run: () => portfolio.getPortfolioOverview('30d'),
  },
  { name: 'listTransactions', minRole: 'VIEWER', run: () => transactions.listTransactions({}) },
  {
    name: 'getTransactionDetail',
    minRole: 'VIEWER',
    run: () => transactions.getTransactionDetail(txnId),
  },
  {
    name: 'getInvestigationWorkspace',
    minRole: 'VIEWER',
    run: () => investigationQ.getInvestigationWorkspace('CUSTOMER', customerId),
  },
  {
    name: 'getCustomerProfile',
    minRole: 'VIEWER',
    run: () => customers.getCustomerProfile(customerId),
  },
  { name: 'listCases', minRole: 'VIEWER', run: () => cases.listCases() },
  { name: 'getCaseBoard', minRole: 'VIEWER', run: () => cases.getCaseBoard() },
  { name: 'listRules', minRole: 'VIEWER', run: () => rules.listRules() },
  { name: 'getTrends', minRole: 'VIEWER', run: () => trends.getTrends() },
  { name: 'listAnomalies', minRole: 'VIEWER', run: () => trends.listAnomalies() },
  { name: 'getRiskNetwork', minRole: 'VIEWER', run: () => network.getRiskNetwork() },
  {
    name: 'runTool(get_transaction)',
    minRole: 'VIEWER',
    run: () => tools.runTool('get_transaction', { transactionId: txnId }),
  },
];

const WRITES: Entry[] = [
  {
    name: 'assignAlert',
    minRole: 'ANALYST',
    run: () => alerts.assignAlert(alertId, null),
  },
  {
    name: 'addNoteAction',
    minRole: 'ANALYST',
    run: asThrowing(() =>
      investigationActions.addNoteAction(
        { error: null, ok: false },
        form({ subjectType: 'CUSTOMER', subjectId: customerId, body: 'Authorization matrix.' }),
      ),
    ),
  },
  {
    name: 'setStatusAction',
    minRole: 'ANALYST',
    run: asThrowing(() =>
      investigationActions.setStatusAction(
        { error: null, ok: false },
        form({ subjectType: 'CUSTOMER', subjectId: customerId, status: 'INVESTIGATING' }),
      ),
    ),
  },
  {
    name: 'promoteToCaseAction',
    minRole: 'ANALYST',
    run: asThrowing(() =>
      caseActions.promoteToCaseAction(
        { error: null, ok: false },
        form({
          subjectType: 'CUSTOMER',
          subjectId: customerId,
          severity: 'HIGH',
          reason: 'Opened by the authorization matrix test.',
        }),
      ),
    ),
  },
  {
    name: 'recordDecisionAction',
    minRole: 'ANALYST',
    run: asThrowing(() =>
      decisionActions.recordDecisionAction(
        { error: null, ok: false },
        form({ caseId: 'CASE-0000-0000', action: 'APPROVE', rationale: 'Matrix test.' }),
      ),
    ),
  },
  {
    name: 'updateRuleAction',
    minRole: 'MANAGER',
    run: asThrowing(() =>
      ruleActions.updateRuleAction(
        { error: null, ok: false },
        form({
          ruleId: 'VEL_BURST_10M',
          weight: '18',
          enabled: 'on',
          params: '{}',
          changeNote: 'Opened by the authorization matrix test.',
        }),
      ),
    ),
  },
];

const ENTRIES = [...READS, ...WRITES];

/**
 * A refusal is a `ForbiddenError` or an `UnauthenticatedError` — never a database error or
 * a null result that merely looks like a refusal.
 */
async function refuses(entry: Entry): Promise<boolean> {
  try {
    await entry.run();
    return false;
  } catch (error) {
    return error instanceof ForbiddenError || error instanceof UnauthenticatedError;
  }
}

/** Allowed means "not refused". Failing for any other reason is not an authorization pass. */
async function allows(entry: Entry): Promise<boolean> {
  try {
    await entry.run();
    return true;
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof UnauthenticatedError) return false;
    // A validation or not-found failure means the guard let it through, which is what is
    // under test here — the entry's own arguments are covered by its own suite.
    return true;
  }
}

const ORDER: Role[] = ['VIEWER', 'ANALYST', 'MANAGER'];

function satisfies(role: Role, minRole: Role): boolean {
  return ORDER.indexOf(role) >= ORDER.indexOf(minRole);
}

describe('authorization matrix', () => {
  it('covers every guarded entry point exactly once', () => {
    const names = ENTRIES.map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);

    // A tripwire against the table silently shrinking, not a completeness proof —
    // completeness is `tests/unit/security/no-unguarded-reads.test.ts`, which walks the
    // filesystem so a new route cannot be missing from both.
    expect(ENTRIES.length).toBe(20);
    expect(READS.length).toBeGreaterThan(WRITES.length);
  });

  it('refuses every entry point to an unauthenticated caller', async () => {
    signedInAs(null);
    for (const entry of ENTRIES) {
      expect({ entry: entry.name, refused: await refuses(entry) }).toEqual({
        entry: entry.name,
        refused: true,
      });
    }
  });

  for (const role of ROLES) {
    it(`gives ${role} exactly the entry points its level implies`, async () => {
      for (const entry of ENTRIES) {
        signedInAs(role);
        const expected = satisfies(role, entry.minRole);
        const actual = expected ? await allows(entry) : !(await refuses(entry));

        expect({ role, entry: entry.name, allowed: actual }).toEqual({
          role,
          entry: entry.name,
          allowed: expected,
        });
      }
    });
  }
});
