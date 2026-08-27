import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildWorld, readAnchor, readSeed } from '../../../prisma/seed/build-world.ts';
import type { SeedWorld } from '../../../prisma/seed/types.ts';

/** Fixed anchor: the dataset must be reproducible on any date, not just today. */
const ANCHOR = new Date('2026-08-22T00:00:00.000Z');
const SEED = 42;

/** Hashes the fields that would surface in the product, in a stable order. */
function hashWorld(world: SeedWorld): Record<string, string> {
  const digest = (rows: unknown[]): string =>
    createHash('sha256')
      .update(
        JSON.stringify(rows, (_key, value) =>
          typeof value === 'bigint' ? value.toString() : value,
        ),
      )
      .digest('hex');

  return {
    customers: digest(world.customers),
    devices: digest(world.devices),
    paymentMethods: digest(world.paymentMethods),
    transactions: digest(world.transactions),
    disputes: digest(world.disputes),
    refunds: digest(world.refunds),
  };
}

describe('seed reproducibility', () => {
  it('produces a byte-identical world from the same seed and anchor', () => {
    const first = buildWorld(SEED, ANCHOR);
    const second = buildWorld(SEED, ANCHOR);

    expect(hashWorld(second.world)).toEqual(hashWorld(first.world));
    expect(second.scenarios).toEqual(first.scenarios);
  });

  it('produces a different world from a different seed', () => {
    const a = buildWorld(SEED, ANCHOR);
    const b = buildWorld(SEED + 1, ANCHOR);

    expect(hashWorld(b.world).transactions).not.toEqual(hashWorld(a.world).transactions);
  });

  it('anchors every timestamp to the supplied instant', () => {
    const { world } = buildWorld(SEED, ANCHOR);
    const latest = Math.max(...world.transactions.map((t) => t.createdAt.getTime()));
    const earliest = Math.min(...world.transactions.map((t) => t.createdAt.getTime()));

    expect(latest).toBeLessThanOrEqual(ANCHOR.getTime());
    expect(ANCHOR.getTime() - earliest).toBeLessThanOrEqual(91 * 86_400_000);
  });
});

describe('seed configuration', () => {
  it('defaults the seed to 42 and rejects a non-integer', () => {
    expect(readSeed({})).toBe(42);
    expect(readSeed({ SEED_RANDOM_SEED: '7' })).toBe(7);
    expect(() => readSeed({ SEED_RANDOM_SEED: 'abc' })).toThrow(/SEED_RANDOM_SEED/);
  });

  it('accepts a pinned anchor and rejects a malformed one', () => {
    expect(readAnchor({ SEED_ANCHOR: '2026-08-22T00:00:00.000Z' })).toEqual(ANCHOR);
    expect(() => readAnchor({ SEED_ANCHOR: 'not-a-date' })).toThrow(/SEED_ANCHOR/);
  });

  it('falls back to the start of the current UTC day when unpinned', () => {
    const anchor = readAnchor({});
    expect(anchor.getUTCHours()).toBe(0);
    expect(anchor.getUTCMinutes()).toBe(0);
    expect(anchor.getUTCSeconds()).toBe(0);
  });
});
