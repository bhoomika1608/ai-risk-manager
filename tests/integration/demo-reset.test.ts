import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RULES } from '@/domain/risk-engine/registry';

/**
 * Demo reset (Phases.md Phase 10 task 6).
 *
 * Two claims under test: it restores the workflow to the seeded starting point in well
 * under thirty seconds, and it leaves the synthetic dataset — the part that makes a
 * rehearsal reproducible — completely untouched.
 */

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const session = vi.hoisted(() => ({
  current: null as { user?: { id: string; role: string; name: string; email: string } } | null,
}));

vi.mock('@/server/auth/config', () => ({
  auth: vi.fn(async () => session.current),
  signIn: vi.fn(),
  signOut: vi.fn(),
  handlers: {},
}));

const { resetDemoState, demoStateSummary } = await import('@/server/services/demo.service');
const { createCase, recordDecision } = await import('@/server/services/case.service');
const { updateRule } = await import('@/server/services/rule-governance.service');

const db = new PrismaClient();
afterAll(async () => db.$disconnect());

let managerId = '';
let customerId = '';

beforeAll(async () => {
  const manager = await db.user.findFirstOrThrow({
    where: { role: 'MANAGER' },
    select: { id: true },
  });
  managerId = manager.id;
  session.current = {
    user: { id: managerId, role: 'MANAGER', name: 'Manager', email: 'm@demo.test' },
  };

  const txn = await db.transaction.findFirstOrThrow({ select: { customerId: true } });
  customerId = txn.customerId;
});

/** The seeded world: deterministic, immutable, and the reason a rehearsal repeats. */
async function dataset() {
  const [transactions, scores, signals, customers, alerts, anomalies, metrics] = await Promise.all([
    db.transaction.count(),
    db.riskScore.aggregate({ _count: true, _sum: { score: true } }),
    db.signal.count(),
    db.customer.count(),
    db.alert.count(),
    db.anomaly.count(),
    db.portfolioMetric.count(),
  ]);

  return {
    transactions,
    scoreCount: scores._count,
    scoreSum: scores._sum.score,
    signals,
    customers,
    alerts,
    anomalies,
    metrics,
  };
}

describe('demo reset', () => {
  it('clears the workflow, restores tuned rules and reopens alerts — quickly', async () => {
    // Dirty the demo the way a rehearsal would.
    const opened = await createCase({
      subjectType: 'CUSTOMER',
      subjectId: customerId,
      severity: 'HIGH',
      reason: 'Opened so the reset has something to clear.',
      actorId: managerId,
    });
    await recordDecision({
      caseId: opened.id,
      actorId: managerId,
      action: 'APPROVE',
      rationale: 'Recorded so the reset has a decision to clear.',
    });
    await updateRule({
      ruleId: 'VEL_BURST_10M',
      actorId: managerId,
      changeNote: 'Tuned so the reset has something to restore.',
      params: { minAttempts: 2 },
    });
    const alert = await db.alert.findFirstOrThrow({ select: { id: true } });
    await db.alert.update({
      where: { id: alert.id },
      data: { assigneeId: managerId, status: 'ACKNOWLEDGED' },
    });

    const before = await demoStateSummary();
    expect(before.cases).toBeGreaterThan(0);
    expect(before.decisions).toBeGreaterThan(0);
    expect(before.tunedRules).toBeGreaterThan(0);

    const datasetBefore = await dataset();
    const result = await resetDemoState(managerId);

    // NFR: a reset between rehearsals must not be something you wait through.
    expect(result.durationMs).toBeLessThan(30_000);
    expect(result.casesRemoved).toBeGreaterThan(0);
    expect(result.rulesRestored).toBe(RULES.length);

    const after = await demoStateSummary();
    expect(after.cases).toBe(0);
    expect(after.decisions).toBe(0);
    expect(after.investigations).toBe(0);
    expect(after.generations).toBe(0);
    expect(after.tunedRules).toBe(0);

    // Every rule is back to exactly what the code ships with.
    const rules = await db.rule.findMany({ select: { id: true, weight: true, params: true } });
    for (const row of rules) {
      const definition = RULES.find((rule) => rule.id === row.id);
      expect({ id: row.id, weight: row.weight }).toEqual({
        id: row.id,
        weight: definition?.weight,
      });
      expect(row.params).toEqual(definition?.params);
    }

    // Alerts are unassigned and open again.
    expect(await db.alert.count({ where: { assigneeId: { not: null } } })).toBe(0);
    expect(await db.alert.count({ where: { status: { not: 'OPEN' } } })).toBe(0);

    // The synthetic dataset is untouched — same rows, same scores, same signals.
    expect(await dataset()).toEqual(datasetBefore);
  });

  it('writes itself to the audit trail rather than erasing without trace', async () => {
    await resetDemoState(managerId);

    const entries = await db.auditLog.findMany({ select: { action: true, actorId: true } });
    // Exactly one entry: everything prior was cleared, and this is the record of clearing it.
    expect(entries).toHaveLength(1);
    expect(entries[0]?.action).toBe('DEMO_RESET');
    expect(entries[0]?.actorId).toBe(managerId);
  });
});
