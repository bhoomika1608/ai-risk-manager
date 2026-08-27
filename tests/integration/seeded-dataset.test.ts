import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import type { SeedManifest } from '../../prisma/seed/manifest.ts';

/**
 * Asserts the loaded dataset against the seed-only manifest.
 *
 * The manifest is the only place that knows which records were planted; the database
 * itself carries no such marker, which is exactly the property being relied on here.
 */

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

describe('row counts', () => {
  it('matches the configured volumes', async () => {
    const [customers, devices, methods, transactions] = await Promise.all([
      db.customer.count(),
      db.device.count(),
      db.paymentMethod.count(),
      db.transaction.count(),
    ]);

    expect(customers).toBeGreaterThanOrEqual(1_200);
    expect(devices).toBeGreaterThanOrEqual(900);
    expect(methods).toBeGreaterThan(customers);
    expect(transactions).toBeGreaterThan(23_000);
    expect(transactions).toBeLessThan(27_000);
  });

  it('holds a 90-day window of traffic', async () => {
    const oldest = await db.transaction.findFirst({
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    });
    const newest = await db.transaction.findFirst({
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (!oldest || !newest) throw new Error('no transactions loaded');

    const spanDays = (newest.createdAt.getTime() - oldest.createdAt.getTime()) / 86_400_000;
    expect(spanDays).toBeGreaterThan(85);
    expect(spanDays).toBeLessThanOrEqual(91);
  });

  it('keeps failure, dispute and refund rates near their configured levels', async () => {
    const [total, failed, disputes, refunds] = await Promise.all([
      db.transaction.count(),
      db.transaction.count({ where: { status: 'FAILED' } }),
      db.dispute.count(),
      db.refund.count(),
    ]);

    expect(failed / total).toBeGreaterThan(0.03);
    expect(failed / total).toBeLessThan(0.07);
    expect(disputes / total).toBeGreaterThan(0.001);
    expect(disputes / total).toBeLessThan(0.006);
    expect(refunds / total).toBeGreaterThan(0.005);
    expect(refunds / total).toBeLessThan(0.02);
  });

  it('spreads traffic across payment methods and merchant categories', async () => {
    const methods = await db.paymentMethod.groupBy({ by: ['type'], _count: true });
    expect(methods.map((row) => row.type).sort()).toEqual(['CARD', 'NETBANKING', 'UPI', 'WALLET']);

    const categories = await db.transaction.groupBy({ by: ['merchantCategory'], _count: true });
    expect(categories.length).toBeGreaterThanOrEqual(8);
  });
});

describe('scenario entities exist with the intended shape', () => {
  it('A — the burst is loaded intact', async () => {
    const entry = scenario('A');
    const rows = await db.transaction.findMany({
      where: { id: { in: entry.transactionIds } },
      orderBy: { createdAt: 'asc' },
    });

    expect(rows).toHaveLength(entry.transactionIds.length);
    const first = rows[0];
    const last = rows.at(-1);
    if (!first || !last) throw new Error('burst boundary missing');
    expect((last.createdAt.getTime() - first.createdAt.getTime()) / 60_000).toBeLessThanOrEqual(12);
    expect(new Set(rows.map((row) => row.deviceId)).size).toBe(1);
  });

  it('C — dev_7f31 is shared by exactly four customers', async () => {
    const entry = scenario('C');
    const device = await db.device.findUnique({ where: { id: 'dev_7f31' } });
    expect(device).not.toBeNull();

    const distinct = await db.transaction.findMany({
      where: { deviceId: 'dev_7f31' },
      distinct: ['customerId'],
      select: { customerId: true },
    });
    expect(distinct).toHaveLength(4);
    expect(distinct.map((row) => row.customerId).sort()).toEqual([...entry.customerIds].sort());

    const total = await db.transaction.aggregate({
      where: { id: { in: entry.transactionIds } },
      _sum: { amountPaise: true },
    });
    expect(total._sum.amountPaise).toBe(61_000_000n);
  });

  it('F — the dispute cluster is loaded and linked to its payments', async () => {
    const entry = scenario('F');
    const disputes = await db.dispute.findMany({
      where: { id: { in: entry.disputeIds } },
      include: { transaction: { include: { paymentMethod: true } } },
    });

    expect(disputes).toHaveLength(7);
    expect(new Set(disputes.map((d) => d.transaction.paymentMethod.issuer)).size).toBe(1);
    expect(new Set(disputes.map((d) => d.transaction.paymentMethod.binCountry))).toEqual(
      new Set(['AE']),
    );
  });

  it('every manifest identifier resolves to a real row', async () => {
    for (const entry of manifest.scenarios) {
      if (entry.customerIds.length > 0) {
        const count = await db.customer.count({ where: { id: { in: entry.customerIds } } });
        expect(count, `${entry.key} customers`).toBe(entry.customerIds.length);
      }
      if (entry.deviceIds.length > 0) {
        const count = await db.device.count({ where: { id: { in: entry.deviceIds } } });
        expect(count, `${entry.key} devices`).toBe(entry.deviceIds.length);
      }
      const transactions = await db.transaction.count({
        where: { id: { in: entry.transactionIds } },
      });
      expect(transactions, `${entry.key} transactions`).toBe(entry.transactionIds.length);
    }
  });
});

describe('planted records are indistinguishable in the database', () => {
  it('shares the identifier shape used by ordinary traffic', async () => {
    const plantedIds = manifest.scenarios.flatMap((entry) => entry.transactionIds);
    const ordinary = await db.transaction.findMany({
      where: { id: { notIn: plantedIds } },
      select: { id: true },
      take: 500,
    });

    for (const row of ordinary) expect(row.id).toMatch(/^txn_[0-9a-f]{6}$/);
    for (const id of plantedIds) expect(id).toMatch(/^txn_[0-9a-f]{6}$/);
  });

  it('exposes no scenario or marker column on any table', async () => {
    const marked = await db.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public'
        AND column_name ~* '(scenario|synthetic|is_?fake|planted|demo_?flag|seeded)'`;

    expect(marked).toEqual([]);
  });
});
