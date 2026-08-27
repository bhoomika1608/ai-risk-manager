import { generateCustomers } from './generators/customers.ts';
import { assignDevices } from './generators/devices.ts';
import { generateDisputesAndRefunds } from './generators/disputes.ts';
import { generatePaymentMethods } from './generators/payment-methods.ts';
import { generateTransactions } from './generators/transactions.ts';
import { IdFactory, Rng } from './rng.ts';
import { SCENARIOS } from './scenarios/index.ts';
import type { ScenarioManifestEntry, SeedContext, SeedWorld } from './types.ts';

/**
 * Builds the entire dataset in memory. Kept free of I/O so tests can generate a world
 * twice and compare, which is how reproducibility is actually verified.
 */
export function buildWorld(
  seed: number,
  anchor: Date,
): { world: SeedWorld; scenarios: ScenarioManifestEntry[] } {
  const ids = new IdFactory(Rng.forLabel(seed, 'identifiers'));

  const customers = generateCustomers(Rng.forLabel(seed, 'customers'), ids, anchor);
  const { devices, devicesByCustomer } = assignDevices(
    Rng.forLabel(seed, 'devices'),
    ids,
    anchor,
    customers,
  );
  const { paymentMethods, methodsByCustomer } = generatePaymentMethods(
    Rng.forLabel(seed, 'payment-methods'),
    ids,
    customers,
  );

  const transactions = generateTransactions({
    rng: Rng.forLabel(seed, 'transactions'),
    ids,
    anchor,
    customers,
    devicesByCustomer,
    methodsByCustomer,
  });

  const { disputes, refunds } = generateDisputesAndRefunds(
    Rng.forLabel(seed, 'disputes'),
    ids,
    anchor,
    transactions,
  );

  const world: SeedWorld = { customers, devices, paymentMethods, transactions, disputes, refunds };

  const context: SeedContext = {
    rng: Rng.forLabel(seed, 'scenarios'),
    ids,
    anchor,
    devicesByCustomer,
    methodsByCustomer,
  };

  const planted = SCENARIOS.map((scenario) => scenario.plant(world, context));

  // Scenario traffic is appended after the baseline, so restore chronological order.
  world.transactions.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  world.disputes.sort((a, b) => a.openedAt.getTime() - b.openedAt.getTime());

  alignDeviceLifetimesToUsage(world);

  return { world, scenarios: planted };
}

/** Narrower than NodeJS.ProcessEnv so tests can pass a partial environment. */
type EnvSource = Record<string, string | undefined>;

/** A fingerprint is captured at the start of the session that carries the payment. */
const DEVICE_FINGERPRINT_LEAD_MS = 30 * 60_000;

/**
 * Re-derives every device's first- and last-seen times from the transactions that
 * actually used it.
 *
 * Drawing those independently made a device's age unrelated to its use, so an ordinary
 * customer's routine payment could land inside 24 hours of a first-seen date it had
 * nothing to do with — manufacturing "new device" findings out of nothing.
 */
function alignDeviceLifetimesToUsage(world: SeedWorld): void {
  const usage = new Map<string, { first: Date; last: Date }>();

  for (const transaction of world.transactions) {
    if (!transaction.deviceId) continue;
    const seen = usage.get(transaction.deviceId);
    if (!seen) {
      usage.set(transaction.deviceId, {
        first: transaction.createdAt,
        last: transaction.createdAt,
      });
      continue;
    }
    if (transaction.createdAt < seen.first) seen.first = transaction.createdAt;
    if (transaction.createdAt > seen.last) seen.last = transaction.createdAt;
  }

  for (const device of world.devices) {
    const seen = usage.get(device.id);
    if (!seen) continue;
    device.firstSeenAt = new Date(seen.first.getTime() - DEVICE_FINGERPRINT_LEAD_MS);
    device.lastSeenAt = seen.last;
  }
}

export function readSeed(env: EnvSource = process.env): number {
  const raw = env.SEED_RANDOM_SEED ?? '42';
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed)) {
    throw new Error(`SEED_RANDOM_SEED must be an integer, received "${raw}"`);
  }
  return parsed;
}

/**
 * All timestamps are generated backwards from an anchor. Pinning SEED_ANCHOR makes a run
 * reproducible on any date; leaving it unset anchors to the start of the current UTC day
 * so a fresh demo dataset always reaches up to today.
 */
export function readAnchor(env: EnvSource = process.env): Date {
  const raw = env.SEED_ANCHOR;
  if (!raw) {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`SEED_ANCHOR must be an ISO 8601 timestamp, received "${raw}"`);
  }
  return parsed;
}
