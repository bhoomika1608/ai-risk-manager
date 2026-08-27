import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, ValidationError } from '@/lib/errors';
import type { Role } from '@/types';
import type { SeedManifest } from '../../prisma/seed/manifest.ts';

/**
 * Phase 8 acceptance against the seeded database.
 *
 * The properties under test are the ones a fintech auditor would ask about: that the
 * evidence a decision was taken against cannot drift, that a decision cannot be edited
 * away, that a viewer cannot record one, and that nothing in the codebase acts on a
 * recommendation by itself.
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

const { createCase, recordDecision, addCaseNote, setCaseStatus, falsePositiveCountsByRule } =
  await import('@/server/services/case.service');
const { getCase, listCases, getCaseBoard } = await import('@/server/queries/cases');

const db = new PrismaClient();
afterAll(async () => db.$disconnect());

const manifest: SeedManifest = JSON.parse(
  readFileSync('prisma/seed-manifest.json', 'utf8'),
) as SeedManifest;

function signedInAs(role: Role, id: string): void {
  session.current = { user: { id, role, name: role, email: `${role}@demo.test` } };
}

const scenarioC = manifest.scenarios.find((entry) => entry.key === 'C');
const subjectId = scenarioC?.customerIds[0] ?? '';

let analystId = '';
let viewerId = '';
const opened: string[] = [];

beforeAll(async () => {
  const [analyst, viewer] = await Promise.all([
    db.user.findFirstOrThrow({ where: { role: 'ANALYST' }, select: { id: true } }),
    db.user.findFirstOrThrow({ where: { role: 'VIEWER' }, select: { id: true } }),
  ]);
  analystId = analyst.id;
  viewerId = viewer.id;
});

afterEach(async () => {
  // Cases created by these tests are removed so runs stay repeatable. Nothing in the
  // application deletes a case; this is test teardown reaching past the service on purpose.
  if (opened.length > 0) {
    await db.auditLog.deleteMany({ where: { entityType: 'CASE', entityId: { in: opened } } });
    await db.case.deleteMany({ where: { id: { in: opened } } });
    opened.length = 0;
  }
});

async function openCase(reason = 'Four accounts share one device and transacted together.') {
  signedInAs('ANALYST', analystId);
  const record = await createCase({
    subjectType: 'CUSTOMER',
    subjectId,
    severity: 'HIGH',
    reason,
    actorId: analystId,
  });
  opened.push(record.id);
  return record.id;
}

describe('case creation', () => {
  it('allocates a CASE-YYYY-NNNN id and freezes a hashed evidence bundle', async () => {
    const id = await openCase();
    expect(id).toMatch(/^CASE-\d{4}-\d{4,}$/);

    const record = await getCase(id);
    expect(record?.bundle?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(record?.bundle?.transactions.length).toBeGreaterThan(0);
    expect(record?.status).toBe('NEW');

    // Creation is audited, in the same transaction as the case itself.
    const audit = await db.auditLog.findFirst({
      where: { entityType: 'CASE', entityId: id, action: 'CASE_CREATED' },
    });
    expect(audit).not.toBeNull();
    expect((audit?.metadata as { evidenceHash?: string }).evidenceHash).toBe(record?.bundle?.hash);
  });

  it('refuses a case with no stated reason', async () => {
    signedInAs('ANALYST', analystId);
    await expect(
      createCase({
        subjectType: 'CUSTOMER',
        subjectId,
        severity: 'HIGH',
        reason: 'bad',
        actorId: analystId,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuses a second open case on the same subject', async () => {
    await openCase();
    signedInAs('ANALYST', analystId);
    await expect(
      createCase({
        subjectType: 'CUSTOMER',
        subjectId,
        severity: 'HIGH',
        reason: 'A second case on the same subject should not be possible.',
        actorId: analystId,
      }),
    ).rejects.toThrow();
  });
});

describe('evidence snapshot stability', () => {
  it('is byte-identical after the subject is rescored', async () => {
    const id = await openCase();
    const before = await db.evidenceBundle.findUniqueOrThrow({ where: { caseId: id } });

    // Rescore the subject's most recent payment, hard enough that a live pack would move.
    const txn = await db.transaction.findFirstOrThrow({
      where: { customerId: subjectId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, riskScore: { select: { score: true, band: true } } },
    });
    const original = txn.riskScore;

    await db.riskScore.update({
      where: { transactionId: txn.id },
      data: { score: 99, band: 'CRITICAL' },
    });

    try {
      const after = await db.evidenceBundle.findUniqueOrThrow({ where: { caseId: id } });
      expect(after.hash).toBe(before.hash);
      expect(JSON.stringify(after.snapshot)).toBe(JSON.stringify(before.snapshot));

      // And the case still reads the frozen figures, not the new ones.
      const record = await getCase(id);
      const shown = record?.bundle?.transactions.find((row) => row.id === txn.id);
      expect(shown?.score).not.toBe(99);
    } finally {
      if (original) {
        await db.riskScore.update({
          where: { transactionId: txn.id },
          data: { score: original.score, band: original.band },
        });
      }
    }
  });
});

describe('decisions', () => {
  it('writes an immutable row, moves the case, and audits — all together', async () => {
    const id = await openCase();
    signedInAs('ANALYST', analystId);

    await recordDecision({
      caseId: id,
      actorId: analystId,
      action: 'APPROVE',
      rationale: 'The device link and the formation window together are convincing.',
    });

    const record = await getCase(id);
    expect(record?.status).toBe('RESOLVED');
    expect(record?.resolution).toBe('CONFIRMED_FRAUD');
    expect(record?.decisions).toHaveLength(1);
    expect(record?.decisions[0]?.actor.id).toBe(analystId);

    const audit = await db.auditLog.findFirst({
      where: { entityType: 'CASE', entityId: id, action: 'DECISION_RECORDED' },
    });
    expect(audit).not.toBeNull();
  });

  it('records a correction as a new decision; both stay visible and the later one governs', async () => {
    const id = await openCase();
    signedInAs('ANALYST', analystId);

    await recordDecision({
      caseId: id,
      actorId: analystId,
      action: 'APPROVE',
      rationale: 'Initial read of the shared-device cluster.',
    });
    await recordDecision({
      caseId: id,
      actorId: analystId,
      action: 'MARK_FALSE_POSITIVE',
      rationale: 'The billing addresses corroborate a shared household, not a fraud ring.',
    });

    const record = await getCase(id);
    expect(record?.decisions).toHaveLength(2);
    // Newest first; the earlier one is marked superseded rather than removed.
    expect(record?.decisions[0]?.action).toBe('MARK_FALSE_POSITIVE');
    expect(record?.decisions[0]?.superseded).toBe(false);
    expect(record?.decisions[1]?.action).toBe('APPROVE');
    expect(record?.decisions[1]?.superseded).toBe(true);
    expect(record?.resolution).toBe('FALSE_POSITIVE');
  });

  it('refuses a reject with no rationale', async () => {
    const id = await openCase();
    signedInAs('ANALYST', analystId);

    await expect(
      recordDecision({ caseId: id, actorId: analystId, action: 'REJECT', rationale: 'no' }),
    ).rejects.toBeInstanceOf(ValidationError);

    expect((await getCase(id))?.decisions).toHaveLength(0);
  });

  it('exposes no way to edit or delete a decision', async () => {
    const service = await import('@/server/services/case.service');
    const surface = Object.keys(service);
    expect(surface.some((name) => /update|edit|delete|remove/i.test(name))).toBe(false);
  });
});

describe('role gates', () => {
  it('lets a viewer read a case end to end', async () => {
    const id = await openCase();
    signedInAs('VIEWER', viewerId);

    const record = await getCase(id);
    expect(record?.id).toBe(id);
    expect(record?.bundle).not.toBeNull();
    expect((await listCases()).total).toBeGreaterThan(0);
    expect(await getCaseBoard()).toHaveLength(4);
  });

  it('refuses a viewer at the server action, not only in the UI', async () => {
    const id = await openCase();
    signedInAs('VIEWER', viewerId);

    const { recordDecisionAction } = await import('@/server/actions/decisions');
    const form = new FormData();
    form.set('caseId', id);
    form.set('action', 'APPROVE');
    form.set('rationale', 'A viewer should never get this far.');

    const state = await recordDecisionAction({ error: null, ok: false }, form);
    expect(state.ok).toBe(false);
    expect(state.error).toMatch(/role/i);
    expect((await getCase(id))?.decisions).toHaveLength(0);
  });

  it('refuses a viewer at the guard directly', async () => {
    signedInAs('VIEWER', viewerId);
    const { requireRole } = await import('@/server/auth/guard');
    await expect(requireRole('ANALYST')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('the case record', () => {
  it('carries notes, status changes and decisions in one ordered history', async () => {
    const id = await openCase();
    signedInAs('ANALYST', analystId);

    await addCaseNote({ caseId: id, actorId: analystId, body: 'Checked the billing addresses.' });
    await setCaseStatus({ caseId: id, actorId: analystId, status: 'INVESTIGATING' });
    await recordDecision({
      caseId: id,
      actorId: analystId,
      action: 'ESCALATE',
      rationale: 'Needs a manager to weigh the shared-household reading.',
    });

    const record = await getCase(id);
    const actions = record?.events.map((event) => event.action) ?? [];

    expect(actions).toContain('CASE_CREATED');
    expect(actions).toContain('CASE_NOTE_ADDED');
    expect(actions).toContain('CASE_STATUS_CHANGED');
    expect(actions).toContain('DECISION_RECORDED');
    // Newest first, so the history reads as a stack of what just happened.
    expect(record?.events[0]?.action).toBe('DECISION_RECORDED');
    expect(record?.notes).toHaveLength(1);

    // Escalation hands the case on rather than concluding it.
    expect(record?.status).toBe('PENDING_DECISION');
    expect(record?.resolution).toBeNull();
  });

  it('counts false positives per rule from the frozen bundles', async () => {
    const id = await openCase();
    signedInAs('ANALYST', analystId);
    await recordDecision({
      caseId: id,
      actorId: analystId,
      action: 'MARK_FALSE_POSITIVE',
      rationale: 'Legitimate shared device in a single household.',
    });

    const counts = await falsePositiveCountsByRule();
    expect(counts.length).toBeGreaterThan(0);
    for (const entry of counts) {
      expect(entry.falsePositives).toBeLessThanOrEqual(entry.totalCases);
      expect(entry.ruleName.length).toBeGreaterThan(0);
    }
  });
});
