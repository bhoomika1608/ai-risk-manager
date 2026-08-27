import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';

/**
 * Query-layer behaviour: filtering, sorting and pagination all happen in Postgres.
 *
 * The guard is stubbed to a viewer so these exercise the query, not the session. The
 * guard's own behaviour is covered by the authorization matrix and the role unit tests.
 */
vi.mock('@/server/auth/guard', () => ({
  requireRole: vi.fn(async () => ({
    id: 'usr_test',
    role: 'VIEWER' as const,
    name: 'Test Viewer',
    email: 'viewer@demo.test',
  })),
}));

const { listTransactions, getTransactionDetail, listMerchantCategories, MAX_PAGE_SIZE } =
  await import('@/server/queries/transactions');

const db = new PrismaClient();
afterAll(async () => db.$disconnect());

describe('listTransactions', () => {
  it('paginates and reports the unpaginated total', async () => {
    const page = await listTransactions({ limit: 25 });
    expect(page.items).toHaveLength(25);
    expect(page.limit).toBe(25);
    expect(page.offset).toBe(0);
    expect(page.total).toBeGreaterThan(20_000);
  });

  it('never returns more than the documented maximum page', async () => {
    const page = await listTransactions({ limit: 10_000 });
    expect(page.items.length).toBeLessThanOrEqual(MAX_PAGE_SIZE);
  });

  it('advances by offset without repeating rows', async () => {
    const first = await listTransactions({ limit: 20 });
    const second = await listTransactions({ limit: 20, offset: 20 });
    const firstIds = new Set(first.items.map((item) => item.id));
    expect(second.items.filter((item) => firstIds.has(item.id))).toEqual([]);
  });

  it('sorts by score descending, with unscored rows excluded from the top', async () => {
    const page = await listTransactions({ sort: { field: 'score', direction: 'desc' }, limit: 30 });
    const scores = page.items.map((item) => item.score ?? -1);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    expect(scores[0]).toBeGreaterThan(60);
  });

  it('sorts by amount and by time', async () => {
    const byAmount = await listTransactions({
      sort: { field: 'amount', direction: 'desc' },
      limit: 10,
    });
    const amounts = byAmount.items.map((item) => BigInt(item.amountPaise));
    for (let i = 1; i < amounts.length; i += 1) {
      expect(amounts[i - 1]! >= amounts[i]!).toBe(true);
    }

    const byTime = await listTransactions({
      sort: { field: 'createdAt', direction: 'asc' },
      limit: 10,
    });
    const times = byTime.items.map((item) => new Date(item.createdAt).getTime());
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('filters by band, status and category', async () => {
    const critical = await listTransactions({ filters: { band: 'CRITICAL' }, limit: 50 });
    expect(critical.items.length).toBeGreaterThan(0);
    expect(critical.items.every((item) => item.band === 'CRITICAL')).toBe(true);

    const failed = await listTransactions({ filters: { status: 'FAILED' }, limit: 50 });
    expect(failed.items.every((item) => item.status === 'FAILED')).toBe(true);

    const travel = await listTransactions({ filters: { merchantCategory: 'travel' }, limit: 50 });
    expect(travel.items.every((item) => item.merchantCategory === 'travel')).toBe(true);
  });

  it('combines filters conjunctively and narrows the total', async () => {
    const all = await listTransactions({ limit: 1 });
    const narrowed = await listTransactions({
      filters: { band: 'CRITICAL', status: 'FAILED' },
      limit: 50,
    });
    expect(narrowed.total).toBeLessThan(all.total);
    expect(
      narrowed.items.every((item) => item.band === 'CRITICAL' && item.status === 'FAILED'),
    ).toBe(true);
  });

  it('filters by identifier prefix across transaction, customer and device', async () => {
    const seed = await listTransactions({ limit: 1 });
    const sample = seed.items[0];
    if (!sample) throw new Error('no transactions loaded');

    const byTxn = await listTransactions({ filters: { query: sample.id } });
    expect(byTxn.items[0]?.id).toBe(sample.id);

    const byCustomer = await listTransactions({ filters: { query: sample.customerId }, limit: 50 });
    expect(byCustomer.items.every((item) => item.customerId === sample.customerId)).toBe(true);
    expect(byCustomer.total).toBeGreaterThan(0);
  });

  it('returns an empty page rather than erroring when nothing matches', async () => {
    const page = await listTransactions({ filters: { query: 'txn_zzzzzzzz' } });
    expect(page.items).toEqual([]);
    expect(page.total).toBe(0);
  });

  it('applies a lower time bound', async () => {
    const from = new Date(Date.now() - 2 * 86_400_000);
    const page = await listTransactions({ filters: { from }, limit: 50 });
    expect(page.items.every((item) => new Date(item.createdAt) >= from)).toBe(true);
  });

  it('answers a filtered page well inside the latency budget', async () => {
    const started = performance.now();
    await listTransactions({
      filters: { band: 'HIGH', status: 'CAPTURED' },
      sort: { field: 'score', direction: 'desc' },
      limit: 50,
    });
    // Phase 3 acceptance: p95 under 300ms on the seeded dataset.
    expect(performance.now() - started).toBeLessThan(300);
  });
});

describe('getTransactionDetail', () => {
  it('returns the score with a decomposition that reconciles', async () => {
    const scored = await listTransactions({
      sort: { field: 'score', direction: 'desc' },
      limit: 1,
    });
    const top = scored.items[0];
    if (!top) throw new Error('no scored transactions');

    const detail = await getTransactionDetail(top.id);
    expect(detail).not.toBeNull();
    expect(detail?.risk?.score).toBe(top.score);
    expect(detail?.signals.length).toBeGreaterThan(0);

    // Every displayed signal carries the numbers the rule compared.
    for (const signal of detail?.signals ?? []) {
      expect(signal.ruleName.length).toBeGreaterThan(0);
      expect(signal.label.length).toBeGreaterThan(0);
      expect(Number.isFinite(signal.observedValue)).toBe(true);
      expect(Number.isFinite(signal.threshold)).toBe(true);
      expect(signal.evidenceRefs.length).toBeGreaterThan(0);
      expect(signal.contribution).toBeCloseTo(signal.weight * signal.normalizedSeverity, 6);
    }

    // The raw score shown is the sum of the contributions shown.
    const summed = (detail?.signals ?? []).reduce(
      (total, signal) => total + signal.contribution,
      0,
    );
    expect(detail?.risk?.rawScore).toBeCloseTo(summed, 6);
  });

  it('orders signals by contribution so the decomposition reads top-down', async () => {
    const scored = await listTransactions({
      sort: { field: 'score', direction: 'desc' },
      limit: 1,
    });
    const detail = await getTransactionDetail(scored.items[0]?.id ?? '');
    const contributions = (detail?.signals ?? []).map((signal) => signal.contribution);
    expect([...contributions].sort((a, b) => b - a)).toEqual(contributions);
  });

  it('exposes only masked customer contact details', async () => {
    const page = await listTransactions({ limit: 1 });
    const detail = await getTransactionDetail(page.items[0]?.id ?? '');
    expect(detail?.customer.emailMasked).toMatch(/^.\*\*\*@.\*\*\*$/);
  });

  it('returns null for an unknown identifier rather than throwing', async () => {
    expect(await getTransactionDetail('txn_missing')).toBeNull();
  });
});

describe('listMerchantCategories', () => {
  it('returns the distinct categories in the dataset', async () => {
    const categories = await listMerchantCategories();
    expect(categories.length).toBeGreaterThanOrEqual(8);
    expect(new Set(categories).size).toBe(categories.length);
    expect([...categories].sort()).toEqual(categories);
  });
});
