import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, UnauthenticatedError, ValidationError } from '@/lib/errors';
import type { Role } from '@/types';
import type { SeedManifest } from '../../prisma/seed/manifest.ts';

/**
 * Phase 5 acceptance against the seeded, scored database.
 *
 * The session is stubbed so each case can act as a specific role; the guard's own
 * behaviour is covered by the authorization matrix.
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

const { getInvestigationWorkspace } = await import('@/server/queries/investigation');
const { getCustomerProfile } = await import('@/server/queries/customers');
const { addInvestigationNote, setInvestigationStatus } =
  await import('@/server/services/investigation.service');
const { listAuditTrail } = await import('@/server/services/audit.service');
const { expandForSubject } = await import('@/server/services/graph.service');

const db = new PrismaClient();
afterAll(async () => db.$disconnect());

const manifest: SeedManifest = JSON.parse(
  readFileSync('prisma/seed-manifest.json', 'utf8'),
) as SeedManifest;

const scenario = (key: string) => {
  const entry = manifest.scenarios.find((candidate) => candidate.key === key);
  if (!entry) throw new Error(`Scenario ${key} missing from manifest`);
  return entry;
};

function signedInAs(role: Role, id = `usr_${role.toLowerCase()}`): void {
  session.current = { user: { id, role, name: role, email: `${role}@demo.test` } };
}

/** Investigations created by these tests, cleaned up so runs stay repeatable. */
const TEST_SUBJECT = 'cust_test_investigation';
let analystId = '';
let viewerId = '';

beforeAll(async () => {
  const [analyst, viewer] = await Promise.all([
    db.user.findFirstOrThrow({ where: { role: 'ANALYST' }, select: { id: true } }),
    db.user.findFirstOrThrow({ where: { role: 'VIEWER' }, select: { id: true } }),
  ]);
  analystId = analyst.id;
  viewerId = viewer.id;
});

afterAll(async () => {
  await db.investigation.deleteMany({ where: { subjectId: { startsWith: 'cust_test_' } } });
});

describe('investigation workspace', () => {
  it('shows every contributing signal with its value, threshold and baseline', async () => {
    signedInAs('VIEWER');
    const spike = scenario('B').transactionIds[0];
    if (!spike) throw new Error('scenario B has no transaction');

    const workspace = await getInvestigationWorkspace('TRANSACTION', spike);
    expect(workspace).not.toBeNull();

    const stored = await db.signal.count({ where: { transactionId: spike } });
    // Every signal the engine recorded is shown — the count comes from the engine, never
    // from a limit applied in the view.
    expect(workspace?.signals).toHaveLength(stored);
    expect(stored).toBeGreaterThan(0);

    for (const signal of workspace?.signals ?? []) {
      expect(Number.isFinite(signal.observedValue)).toBe(true);
      expect(Number.isFinite(signal.threshold)).toBe(true);
      expect(signal.ruleName.length).toBeGreaterThan(0);
      expect(signal.label.length).toBeGreaterThan(0);
      expect(signal.evidenceRefs.length).toBeGreaterThan(0);
      expect(signal.contribution).toBeCloseTo(signal.weight * signal.normalizedSeverity, 6);
    }
    expect(workspace?.signals.some((signal) => signal.baseline !== null)).toBe(true);
  });

  it('reveals scenario C as four accounts linked within two hops, with edge types named', async () => {
    signedInAs('VIEWER');
    const entry = scenario('C');
    const root = entry.customerIds[0];
    if (!root) throw new Error('scenario C has no customers');

    const workspace = await getInvestigationWorkspace('CUSTOMER', root);
    const reached = new Set((workspace?.graph ?? []).map((node) => node.id));

    for (const customerId of entry.customerIds) {
      expect(reached.has(customerId), `${customerId} reachable`).toBe(true);
    }

    const edges = (workspace?.graph ?? []).filter((node) => !node.isSubject);
    expect(edges.length).toBeGreaterThanOrEqual(3);
    for (const edge of edges) {
      // No link is asserted without saying what kind it is.
      expect(edge.linkType, edge.id).toBeTruthy();
      expect(edge.viaId, edge.id).toBeTruthy();
      expect(edge.depth).toBeLessThanOrEqual(2);
    }
    expect(edges.some((edge) => edge.linkType === 'SHARED_DEVICE')).toBe(true);
  });

  it('answers a depth-2 graph query well inside the latency budget and node cap', async () => {
    const root = scenario('C').customerIds[0];
    if (!root) throw new Error('scenario C has no customers');

    const started = performance.now();
    const nodes = await expandForSubject('CUSTOMER', root, { depth: 2 });
    const elapsed = performance.now() - started;

    expect(elapsed).toBeLessThan(500);
    expect(nodes.length).toBeLessThanOrEqual(200);
    expect(nodes.every((node) => node.depth <= 2)).toBe(true);
  });

  it('builds a timeline and related list grounded in stored rows', async () => {
    signedInAs('VIEWER');
    const spike = scenario('B').transactionIds[0];
    if (!spike) throw new Error('scenario B has no transaction');

    const workspace = await getInvestigationWorkspace('TRANSACTION', spike);

    expect(workspace?.timeline.length).toBeGreaterThan(0);
    const ordered = (workspace?.timeline ?? []).map((event) => new Date(event.at).getTime());
    expect([...ordered].sort((a, b) => b - a)).toEqual(ordered);

    // Every related row states why it is related.
    for (const related of workspace?.related ?? []) {
      expect(related.reasons.length).toBeGreaterThan(0);
      expect(related.explanation).not.toBe('No shared attributes.');
    }

    // Every cited reference is checked against the database, not assumed.
    for (const record of workspace?.evidence ?? []) {
      expect(typeof record.resolved).toBe('boolean');
      expect(record.citedBy.length).toBeGreaterThan(0);
    }
    expect((workspace?.evidence ?? []).every((record) => record.resolved)).toBe(true);
  });

  it('supports transaction, customer and device subjects', async () => {
    signedInAs('VIEWER');
    const entry = scenario('C');
    const device = entry.deviceIds[0];
    const customer = entry.customerIds[0];
    const transaction = entry.transactionIds[0];
    if (!device || !customer || !transaction) throw new Error('scenario C incomplete');

    expect(await getInvestigationWorkspace('DEVICE', device)).not.toBeNull();
    expect(await getInvestigationWorkspace('CUSTOMER', customer)).not.toBeNull();
    expect(await getInvestigationWorkspace('TRANSACTION', transaction)).not.toBeNull();
    expect(await getInvestigationWorkspace('TRANSACTION', 'txn_missing')).toBeNull();
    expect(await getInvestigationWorkspace('CUSTOMER', 'cust_missing')).toBeNull();
  });

  it('refuses to load without a session', async () => {
    session.current = null;
    await expect(getInvestigationWorkspace('CUSTOMER', 'cust_anything')).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });
});

describe('analyst notes', () => {
  it('are append-only: the service exposes no way to change or remove one', async () => {
    const service = await import('@/server/services/investigation.service');
    const exported = Object.keys(service);

    // The guarantee is structural, not a convention (Rules.md §16.7).
    expect(exported.some((name) => /update|edit|delete|remove/i.test(name))).toBe(false);
    expect(exported).toContain('addInvestigationNote');
  });

  it('records a note and keeps earlier ones untouched', async () => {
    signedInAs('ANALYST', analystId);
    await addInvestigationNote({
      subjectType: 'CUSTOMER',
      subjectId: TEST_SUBJECT,
      actorId: analystId,
      body: 'First observation: device shared across accounts.',
    });
    await addInvestigationNote({
      subjectType: 'CUSTOMER',
      subjectId: TEST_SUBJECT,
      actorId: analystId,
      body: 'Second observation: correcting the first.',
    });

    const notes = await db.investigationNote.findMany({
      where: { investigation: { subjectId: TEST_SUBJECT } },
      orderBy: { createdAt: 'asc' },
      select: { body: true },
    });

    expect(notes).toHaveLength(2);
    // A correction is another note; the original text survives verbatim.
    expect(notes[0]?.body).toBe('First observation: device shared across accounts.');
  });

  it('rejects an empty or oversized note', async () => {
    await expect(
      addInvestigationNote({
        subjectType: 'CUSTOMER',
        subjectId: TEST_SUBJECT,
        actorId: analystId,
        body: '  ',
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      addInvestigationNote({
        subjectType: 'CUSTOMER',
        subjectId: TEST_SUBJECT,
        actorId: analystId,
        body: 'x'.repeat(5_000),
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('writes an audit entry naming the actor', async () => {
    const investigation = await db.investigation.findFirstOrThrow({
      where: { subjectId: TEST_SUBJECT },
      select: { id: true },
    });
    const trail = await listAuditTrail('INVESTIGATION', investigation.id);

    const noteEntries = trail.filter((entry) => entry.action === 'INVESTIGATION_NOTE_ADDED');
    expect(noteEntries.length).toBeGreaterThanOrEqual(2);
    for (const entry of noteEntries) {
      expect(entry.actorId).toBe(analystId);
      expect(Date.parse(entry.createdAt)).not.toBeNaN();
    }
  });
});

describe('status workflow', () => {
  it('records a change with actor and timestamp in the audit log', async () => {
    await setInvestigationStatus({
      subjectType: 'CUSTOMER',
      subjectId: TEST_SUBJECT,
      actorId: analystId,
      status: 'INVESTIGATING',
    });

    const investigation = await db.investigation.findFirstOrThrow({
      where: { subjectId: TEST_SUBJECT },
      select: { id: true, status: true },
    });
    expect(investigation.status).toBe('INVESTIGATING');

    const trail = await listAuditTrail('INVESTIGATION', investigation.id);
    const change = trail.find((entry) => entry.action === 'INVESTIGATION_STATUS_CHANGED');
    expect(change?.actorId).toBe(analystId);
    expect(change?.metadata).toMatchObject({ from: 'NEW', to: 'INVESTIGATING' });
    expect(Date.parse(change?.createdAt ?? '')).not.toBeNaN();
  });

  it('refuses a transition the workflow does not allow', async () => {
    await expect(
      setInvestigationStatus({
        subjectType: 'CUSTOMER',
        subjectId: TEST_SUBJECT,
        actorId: analystId,
        status: 'RESOLVED',
        resolution: 'FALSE_POSITIVE',
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('requires an outcome to resolve, and clears it when reopened', async () => {
    await setInvestigationStatus({
      subjectType: 'CUSTOMER',
      subjectId: TEST_SUBJECT,
      actorId: analystId,
      status: 'PENDING_DECISION',
    });

    await expect(
      setInvestigationStatus({
        subjectType: 'CUSTOMER',
        subjectId: TEST_SUBJECT,
        actorId: analystId,
        status: 'RESOLVED',
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await setInvestigationStatus({
      subjectType: 'CUSTOMER',
      subjectId: TEST_SUBJECT,
      actorId: analystId,
      status: 'RESOLVED',
      resolution: 'CONFIRMED_FRAUD',
    });
    expect(
      (await db.investigation.findFirstOrThrow({ where: { subjectId: TEST_SUBJECT } })).resolution,
    ).toBe('CONFIRMED_FRAUD');

    await setInvestigationStatus({
      subjectType: 'CUSTOMER',
      subjectId: TEST_SUBJECT,
      actorId: analystId,
      status: 'INVESTIGATING',
    });
    const reopened = await db.investigation.findFirstOrThrow({
      where: { subjectId: TEST_SUBJECT },
    });
    // A reopened investigation must not carry a stale outcome.
    expect(reopened.status).toBe('INVESTIGATING');
    expect(reopened.resolution).toBeNull();
  });
});

describe('role gating', () => {
  it('lets a viewer read the workspace', async () => {
    signedInAs('VIEWER', viewerId);
    const customer = scenario('C').customerIds[0];
    if (!customer) throw new Error('scenario C has no customers');
    expect(await getInvestigationWorkspace('CUSTOMER', customer)).not.toBeNull();
  });

  it('refuses a viewer both write paths, server-side', async () => {
    signedInAs('VIEWER', viewerId);
    const { addNoteAction, setStatusAction } = await import('@/server/actions/investigation');

    const noteForm = new FormData();
    noteForm.set('subjectType', 'CUSTOMER');
    noteForm.set('subjectId', TEST_SUBJECT);
    noteForm.set('body', 'A viewer should not be able to write this.');
    const noteResult = await addNoteAction({ error: null, ok: false }, noteForm);
    expect(noteResult.ok).toBe(false);
    expect(noteResult.error).toBeTruthy();

    const statusForm = new FormData();
    statusForm.set('subjectType', 'CUSTOMER');
    statusForm.set('subjectId', TEST_SUBJECT);
    statusForm.set('status', 'PENDING_DECISION');
    const statusResult = await setStatusAction({ error: null, ok: false }, statusForm);
    expect(statusResult.ok).toBe(false);

    // Nothing was written by either attempt.
    const notes = await db.investigationNote.count({
      where: {
        investigation: { subjectId: TEST_SUBJECT },
        body: { contains: 'viewer should not' },
      },
    });
    expect(notes).toBe(0);
  });

  it('rejects the guard directly for a viewer', async () => {
    signedInAs('VIEWER', viewerId);
    const { requireRole } = await import('@/server/auth/guard');
    await expect(requireRole('ANALYST')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('customer profile', () => {
  it('returns lifetime, recent, spend, device and link detail from stored rows', async () => {
    signedInAs('VIEWER', viewerId);
    const customerId = scenario('C').customerIds[0];
    if (!customerId) throw new Error('scenario C has no customers');

    const profile = await getCustomerProfile(customerId);
    expect(profile).not.toBeNull();
    if (!profile) return;

    const stored = await db.transaction.count({ where: { customerId } });
    expect(profile.lifetime.transactionCount).toBe(stored);
    expect(BigInt(profile.lifetime.totalPaise)).toBeGreaterThan(0n);
    expect(profile.emailMasked).toMatch(/^.\*\*\*@.\*\*\*$/);
    expect(profile.spendDistribution.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(stored);
    expect(profile.knownDevices.some((device) => device.id === 'dev_7f31')).toBe(true);
    // The shared device is what makes this account interesting.
    expect(profile.knownDevices.find((device) => device.id === 'dev_7f31')?.sharedWith).toBe(4);
    expect(profile.linkedCustomers.length).toBeGreaterThanOrEqual(3);
    expect(profile.last30Days.transactionCount).toBeLessThanOrEqual(
      profile.lifetime.transactionCount,
    );
  });

  it('returns null for an unknown customer rather than throwing', async () => {
    signedInAs('VIEWER', viewerId);
    expect(await getCustomerProfile('cust_missing')).toBeNull();
  });
});
