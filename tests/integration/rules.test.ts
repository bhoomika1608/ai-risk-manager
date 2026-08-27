import { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, ValidationError } from '@/lib/errors';
import { RULES } from '@/domain/risk-engine/registry';
import type { Role } from '@/types';

/**
 * Phase 9 acceptance for rules governance.
 *
 * The properties under test are the ones that make risk logic governable rather than
 * merely visible: an edit is versioned and audited, it does not rewrite history, and a
 * dry-run is a read that happens to be expensive — never a write.
 */

const session = vi.hoisted(() => ({
  current: null as { user?: { id: string; role: string; name: string; email: string } } | null,
}));

vi.mock('@/server/auth/config', () => ({
  auth: vi.fn(async () => session.current),
  signIn: vi.fn(),
  signOut: vi.fn(),
  handlers: {},
}));

const { updateRule, dryRunRule } = await import('@/server/services/rule-governance.service');
const { listRules, getRuleDetail } = await import('@/server/queries/rules');

const db = new PrismaClient();
afterAll(async () => db.$disconnect());

function signedInAs(role: Role, id: string): void {
  session.current = { user: { id, role, name: role, email: `${role}@demo.test` } };
}

const RULE = 'VEL_BURST_10M';
let managerId = '';
let analystId = '';
let viewerId = '';

beforeAll(async () => {
  const [manager, analyst, viewer] = await Promise.all([
    db.user.findFirstOrThrow({ where: { role: 'MANAGER' }, select: { id: true } }),
    db.user.findFirstOrThrow({ where: { role: 'ANALYST' }, select: { id: true } }),
    db.user.findFirstOrThrow({ where: { role: 'VIEWER' }, select: { id: true } }),
  ]);
  managerId = manager.id;
  analystId = analyst.id;
  viewerId = viewer.id;
});

afterEach(async () => {
  // Restore the rule to what the code ships with, so runs stay repeatable. Nothing in the
  // application resets a rule; this reaches past the service on purpose.
  const definition = RULES.find((rule) => rule.id === RULE);
  if (definition) {
    await db.rule.update({
      where: { id: RULE },
      data: {
        weight: definition.weight,
        params: definition.params,
        enabled: true,
        version: 1,
        updatedBy: null,
      },
    });
  }
  await db.auditLog.deleteMany({ where: { entityType: 'RULE' } });
});

describe('the rule set as published', () => {
  it('lists every rule with the description the code ships with', async () => {
    signedInAs('VIEWER', viewerId);
    const rules = await listRules();

    expect(rules).toHaveLength(RULES.length);
    for (const rule of rules) {
      const definition = RULES.find((candidate) => candidate.id === rule.id);
      // Name and description come from the code, never from the editable row, so they
      // cannot drift away from what the rule actually does.
      expect(rule.description).toBe(definition?.description);
      expect(rule.name).toBe(definition?.name);
      expect(Object.keys(rule.defaultParams)).toEqual(Object.keys(definition?.params ?? {}));
    }
  });

  it('carries a firing history and the false positives a human recorded', async () => {
    signedInAs('VIEWER', viewerId);
    const rules = await listRules();

    expect(rules.some((rule) => rule.fires7d > 0)).toBe(true);
    for (const rule of rules) {
      expect(rule.fires7d).toBeGreaterThanOrEqual(0);
      expect(rule.falsePositives).toBeLessThanOrEqual(rule.casesSeen);
    }
  });
});

describe('editing a rule', () => {
  it('bumps the version, records the note and the before/after, and names the actor', async () => {
    signedInAs('MANAGER', managerId);

    const { version } = await updateRule({
      ruleId: RULE,
      actorId: managerId,
      changeNote: 'Bursts of four were slipping past in the payouts cohort.',
      params: { minAttempts: 4 },
    });
    expect(version).toBe(2);

    const { rule, changes } = await getRuleDetail(RULE);
    expect(rule.version).toBe(2);
    expect(rule.params.minAttempts).toBe(4);
    // Untouched parameters keep their values: a patch is a patch, not a replace.
    expect(rule.params.windowMinutes).toBe(rule.defaultParams.windowMinutes);

    expect(changes).toHaveLength(1);
    expect(changes[0]?.note).toMatch(/payouts cohort/);
    expect(changes[0]?.summary).toContain('minAttempts 5 → 4');
    expect(changes[0]?.actorName).not.toBeNull();
  });

  it('does not rewrite a single stored score or signal', async () => {
    signedInAs('MANAGER', managerId);

    const before = await Promise.all([
      db.signal.count({ where: { ruleId: RULE } }),
      db.riskScore.aggregate({ _sum: { score: true }, _count: true }),
    ]);

    await updateRule({
      ruleId: RULE,
      actorId: managerId,
      changeNote: 'Tightening the burst threshold to see what it catches.',
      params: { minAttempts: 2 },
      weight: 30,
    });

    const after = await Promise.all([
      db.signal.count({ where: { ruleId: RULE } }),
      db.riskScore.aggregate({ _sum: { score: true }, _count: true }),
    ]);

    // A score states what the rules said when it was computed. Restating the past is how
    // a risk system loses the ability to explain a decision it already took.
    expect(after[0]).toBe(before[0]);
    expect(after[1]._count).toBe(before[1]._count);
    expect(after[1]._sum.score).toBe(before[1]._sum.score);
  });

  it('refuses a change with no note', async () => {
    signedInAs('MANAGER', managerId);
    await expect(
      updateRule({
        ruleId: RULE,
        actorId: managerId,
        changeNote: 'why',
        params: { minAttempts: 4 },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuses a parameter the rule does not read', async () => {
    signedInAs('MANAGER', managerId);
    await expect(
      updateRule({
        ruleId: RULE,
        actorId: managerId,
        changeNote: 'Trying a parameter that does not exist.',
        params: { notARealParameter: 7 },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuses an analyst at the server action, not only in the UI', async () => {
    signedInAs('ANALYST', analystId);

    const { updateRuleAction } = await import('@/server/actions/rules');
    const form = new FormData();
    form.set('ruleId', RULE);
    form.set('weight', '30');
    form.set('enabled', 'on');
    form.set('params', JSON.stringify({ minAttempts: 2 }));
    form.set('changeNote', 'An analyst should never get this far.');

    const state = await updateRuleAction({ error: null, ok: false }, form);
    expect(state.ok).toBe(false);
    expect((await getRuleDetail(RULE)).rule.version).toBe(1);
  });

  it('refuses an analyst at the guard directly', async () => {
    signedInAs('ANALYST', analystId);
    const { requireRole } = await import('@/server/auth/guard');
    await expect(requireRole('MANAGER')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('dry run', () => {
  it('reproduces the stored count exactly when nothing is changed', async () => {
    signedInAs('MANAGER', managerId);

    // The preview must be computed the same way the scoring pass computes the real thing.
    // A preview that disagreed with reality would be worse than no preview.
    for (const ruleId of [RULE, 'AMT_DEVIATION', 'CB_HISTORY']) {
      const result = await dryRunRule({ ruleId, params: {} });
      expect({ ruleId, fires: result.proposedFires }).toEqual({
        ruleId,
        fires: result.currentFires,
      });
    }
  });

  it('shows the impact of a looser threshold and returns well inside the budget', async () => {
    signedInAs('MANAGER', managerId);
    const result = await dryRunRule({ ruleId: RULE, params: { minAttempts: 3 } });

    expect(result.proposedFires).toBeGreaterThanOrEqual(result.currentFires);
    expect(result.transactionsEvaluated).toBeGreaterThan(0);
    expect(result.windowDays).toBe(7);
    // NFR: under five seconds.
    expect(result.computedInMs).toBeLessThan(5_000);
  });

  it('reports zero fires for a rule turned off, without touching the rule', async () => {
    signedInAs('MANAGER', managerId);
    const result = await dryRunRule({ ruleId: RULE, params: {}, enabled: false });

    expect(result.proposedFires).toBe(0);
    expect((await getRuleDetail(RULE)).rule.enabled).toBe(true);
  });

  it('mutates nothing at all', async () => {
    signedInAs('MANAGER', managerId);

    const before = await snapshot();
    await dryRunRule({ ruleId: RULE, params: { minAttempts: 2, windowMinutes: 60 } });
    const after = await snapshot();

    expect(after).toEqual(before);
  });

  it('refuses a parameter the rule does not read', async () => {
    signedInAs('MANAGER', managerId);
    await expect(
      dryRunRule({ ruleId: RULE, params: { notARealParameter: 1 } }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

/** Everything a dry-run could plausibly disturb. */
async function snapshot() {
  const [signals, scores, rule, alerts, anomalies] = await Promise.all([
    db.signal.count(),
    db.riskScore.aggregate({ _sum: { score: true }, _count: true }),
    db.rule.findUniqueOrThrow({
      where: { id: RULE },
      select: { weight: true, params: true, enabled: true, version: true },
    }),
    db.alert.count(),
    db.anomaly.count(),
  ]);

  return {
    signals,
    scoreCount: scores._count,
    scoreSum: scores._sum.score,
    rule: JSON.stringify(rule),
    alerts,
    anomalies,
  };
}
