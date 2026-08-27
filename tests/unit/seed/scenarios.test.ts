import { describe, expect, it } from 'vitest';
import { buildWorld } from '../../../prisma/seed/build-world.ts';
import type { ScenarioManifestEntry } from '../../../prisma/seed/types.ts';

const ANCHOR = new Date('2026-08-22T00:00:00.000Z');
const { world, scenarios } = buildWorld(42, ANCHOR);

const byKey = (key: string): ScenarioManifestEntry => {
  const entry = scenarios.find((scenario) => scenario.key === key);
  if (!entry) throw new Error(`Scenario ${key} was not planted`);
  return entry;
};

const txById = new Map(world.transactions.map((transaction) => [transaction.id, transaction]));
const transactionsFor = (entry: ScenarioManifestEntry) =>
  entry.transactionIds
    .map((id) => txById.get(id))
    .filter((transaction): transaction is NonNullable<typeof transaction> => Boolean(transaction))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

describe('planted scenarios', () => {
  it('plants all six', () => {
    expect(scenarios.map((scenario) => scenario.key).sort()).toEqual([
      'A',
      'B',
      'C',
      'D',
      'E',
      'F',
    ]);
  });

  it('A — 40 near-identical low-value attempts on one device inside 12 minutes, ~70% declined', () => {
    const transactions = transactionsFor(byKey('A'));
    expect(transactions).toHaveLength(40);

    const first = transactions[0];
    const last = transactions.at(-1);
    if (!first || !last) throw new Error('missing burst boundary');

    expect((last.createdAt.getTime() - first.createdAt.getTime()) / MINUTE).toBeLessThanOrEqual(12);
    expect(new Set(transactions.map((t) => t.deviceId)).size).toBe(1);

    const failureShare =
      transactions.filter((t) => t.status === 'FAILED').length / transactions.length;
    expect(failureShare).toBeGreaterThan(0.55);
    expect(failureShare).toBeLessThan(0.85);

    // Amount clustering is the card-testing signature.
    expect(new Set(transactions.map((t) => t.amountPaise)).size).toBeLessThanOrEqual(5);
    expect(Math.max(...transactions.map((t) => Number(t.amountPaise)))).toBeLessThanOrEqual(1_000);
  });

  it('B — spike is ~4.2x the 30-day mean and lands on a device first seen hours earlier', () => {
    const entry = byKey('B');
    const spikeId = entry.transactionIds[0];
    const spike = spikeId ? txById.get(spikeId) : undefined;
    if (!spike) throw new Error('missing spike transaction');

    const priors = world.transactions.filter(
      (t) =>
        t.customerId === spike.customerId &&
        t.id !== spike.id &&
        t.createdAt < spike.createdAt &&
        t.createdAt.getTime() >= spike.createdAt.getTime() - 30 * DAY,
    );

    expect(priors.length).toBeGreaterThanOrEqual(5);
    const mean = priors.reduce((sum, t) => sum + Number(t.amountPaise), 0) / priors.length;
    expect(Number(spike.amountPaise) / mean).toBeGreaterThan(3.8);
    expect(Number(spike.amountPaise) / mean).toBeLessThan(4.6);

    const device = world.devices.find((candidate) => candidate.id === spike.deviceId);
    if (!device) throw new Error('missing spike device');
    const ageHours = (spike.createdAt.getTime() - device.firstSeenAt.getTime()) / HOUR;
    expect(ageHours).toBeGreaterThan(0);
    expect(ageHours).toBeLessThanOrEqual(24);
  });

  it('C — four accounts formed within 38h share one device and one /24', () => {
    const entry = byKey('C');
    expect(entry.customerIds).toHaveLength(4);
    expect(entry.deviceIds).toEqual(['dev_7f31']);

    const customers = entry.customerIds
      .map((id) => world.customers.find((candidate) => candidate.id === id))
      .filter((customer): customer is NonNullable<typeof customer> => Boolean(customer))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

    const first = customers[0];
    const last = customers.at(-1);
    if (!first || !last) throw new Error('missing cluster boundary');
    expect((last.createdAt.getTime() - first.createdAt.getTime()) / HOUR).toBeCloseTo(38, 0);

    // Distinct identities and distinct instruments — only the device and network link them.
    expect(new Set(customers.map((c) => c.emailRoot)).size).toBe(4);
    const cards = world.paymentMethods.filter((method) =>
      entry.customerIds.includes(method.customerId),
    );
    expect(new Set(cards.map((card) => card.fingerprint)).size).toBe(4);

    const transactions = transactionsFor(entry);
    expect(transactions).toHaveLength(11);
    expect(new Set(transactions.map((t) => t.deviceId))).toEqual(new Set(['dev_7f31']));
    expect(new Set(transactions.map((t) => t.ipSubnet)).size).toBe(1);
    expect(transactions.reduce((sum, t) => sum + t.amountPaise, 0n)).toBe(61_000_000n);
  });

  it('D — the same card appears in two cities at an impossible speed', () => {
    const transactions = transactionsFor(byKey('D'));
    expect(transactions).toHaveLength(2);
    const [from, to] = transactions;
    if (!from || !to) throw new Error('missing travel pair');

    expect(from.paymentMethodId).toBe(to.paymentMethodId);
    expect(from.geoCity).toBe('Mumbai');
    expect(to.geoCity).toBe('Jakarta');

    const minutes = (to.createdAt.getTime() - from.createdAt.getTime()) / MINUTE;
    expect(minutes).toBeCloseTo(45, 0);
    expect(haversineKm(from, to) / (minutes / 60)).toBeGreaterThan(900);
  });

  it('E — travel failure rate steps to roughly 22% across a six-hour window', () => {
    const transactions = transactionsFor(byKey('E'));
    const first = transactions[0];
    const last = transactions.at(-1);
    if (!first || !last) throw new Error('missing surge boundary');

    expect((last.createdAt.getTime() - first.createdAt.getTime()) / HOUR).toBeLessThanOrEqual(6);

    const inWindow = world.transactions.filter(
      (t) =>
        t.merchantCategory === 'travel' &&
        t.createdAt >= first.createdAt &&
        t.createdAt <= last.createdAt,
    );
    const windowRate = inWindow.filter((t) => t.status === 'FAILED').length / inWindow.length;

    const outside = world.transactions.filter(
      (t) =>
        t.merchantCategory === 'travel' &&
        (t.createdAt < first.createdAt || t.createdAt > last.createdAt),
    );
    const baselineRate = outside.filter((t) => t.status === 'FAILED').length / outside.length;

    expect(windowRate).toBeGreaterThan(0.17);
    expect(windowRate).toBeLessThan(0.27);
    expect(baselineRate).toBeLessThan(0.07);
    expect(windowRate / baselineRate).toBeGreaterThan(3);

    // A platform-level failure is not one customer's problem.
    expect(new Set(transactions.map((t) => t.customerId)).size).toBeGreaterThan(20);
  });

  it('F — seven disputes within 14 days share issuer, BIN country and city', () => {
    const entry = byKey('F');
    expect(entry.disputeIds).toHaveLength(7);

    const disputes = world.disputes
      .filter((dispute) => entry.disputeIds.includes(dispute.id))
      .sort((a, b) => a.openedAt.getTime() - b.openedAt.getTime());

    const first = disputes[0];
    const last = disputes.at(-1);
    if (!first || !last) throw new Error('missing dispute boundary');
    expect((last.openedAt.getTime() - first.openedAt.getTime()) / DAY).toBeLessThanOrEqual(14);

    const transactions = transactionsFor(entry);
    const cards = transactions.map((transaction) =>
      world.paymentMethods.find((method) => method.id === transaction.paymentMethodId),
    );
    expect(new Set(cards.map((card) => card?.issuer)).size).toBe(1);
    expect(new Set(cards.map((card) => card?.binCountry))).toEqual(new Set(['AE']));
    expect(new Set(transactions.map((t) => t.geoCity)).size).toBe(1);
  });
});

describe('scenario records are indistinguishable from ordinary traffic', () => {
  const scenarioTransactionIds = new Set(scenarios.flatMap((scenario) => scenario.transactionIds));

  it('carries no marker field and uses the shared identifier shapes', () => {
    const sample = world.transactions.filter((t) => scenarioTransactionIds.has(t.id)).slice(0, 50);
    const ordinary = world.transactions
      .filter((t) => !scenarioTransactionIds.has(t.id))
      .slice(0, 50);

    expect(sample.length).toBeGreaterThan(0);
    for (const transaction of [...sample, ...ordinary]) {
      expect(Object.keys(transaction).sort()).toEqual(Object.keys(ordinary[0] ?? {}).sort());
      expect(transaction.id).toMatch(/^txn_[0-9a-f]{6}$/);
    }

    for (const customer of world.customers) expect(customer.id).toMatch(/^cust_[0-9a-f]{6}$/);
    for (const device of world.devices) expect(device.id).toMatch(/^dev_[0-9a-f]{4}$/);
  });

  it('assigns every identifier exactly once', () => {
    const ids = world.transactions.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    const customerIds = world.customers.map((c) => c.id);
    expect(new Set(customerIds).size).toBe(customerIds.length);
  });
});

function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6_371;
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
