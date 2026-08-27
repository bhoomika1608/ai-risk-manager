import { PrismaClient } from '@prisma/client';
import { buildWorld, readAnchor, readSeed } from './build-world.ts';
import { generateUsers } from './generators/users.ts';
import { buildManifest, writeManifest } from './manifest.ts';
import type { SeedWorld } from './types.ts';
import { VOLUMES } from './world.ts';

/**
 * Seed orchestrator: generate -> plant scenarios -> load.
 *
 * The seed clears before it writes, so it is idempotent and safe to re-run. It is
 * deliberately not wrapped in one interactive transaction: a bulk load of this size
 * would sit well past any sensible transaction timeout, and a half-finished run is
 * fully recoverable by simply running it again.
 */

const BATCH_SIZE = 2_000;

/**
 * Demo operators are upserted rather than cleared and recreated: they own audit entries
 * and decisions in later phases, and those must survive a data reseed.
 */
async function upsertUsers(prisma: PrismaClient, password: string): Promise<number> {
  const users = await generateUsers(password);
  for (const user of users) {
    await prisma.user.upsert({
      where: { id: user.id },
      create: user,
      update: {
        email: user.email,
        name: user.name,
        role: user.role,
        passwordHash: user.passwordHash,
      },
    });
  }
  return users.length;
}

async function clear(prisma: PrismaClient): Promise<void> {
  // Children first: the schema restricts deletes that would orphan audit-bearing rows.
  await prisma.signal.deleteMany();
  await prisma.riskScore.deleteMany();
  await prisma.dispute.deleteMany();
  await prisma.refund.deleteMany();
  await prisma.transaction.deleteMany();
  await prisma.customerRiskScore.deleteMany();
  await prisma.paymentMethod.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.device.deleteMany();
  await prisma.entityLink.deleteMany();
  await prisma.anomaly.deleteMany();
  await prisma.baseline.deleteMany();
  await prisma.portfolioMetric.deleteMany();
}

async function loadInBatches<T>(
  rows: T[],
  insert: (batch: T[]) => Promise<unknown>,
): Promise<void> {
  for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
    await insert(rows.slice(offset, offset + BATCH_SIZE));
  }
}

async function load(prisma: PrismaClient, world: SeedWorld): Promise<void> {
  await loadInBatches(world.customers, (batch) => prisma.customer.createMany({ data: batch }));
  await loadInBatches(world.devices, (batch) => prisma.device.createMany({ data: batch }));
  await loadInBatches(world.paymentMethods, (batch) =>
    prisma.paymentMethod.createMany({ data: batch }),
  );
  await loadInBatches(world.transactions, (batch) =>
    prisma.transaction.createMany({ data: batch }),
  );
  await loadInBatches(world.disputes, (batch) => prisma.dispute.createMany({ data: batch }));
  await loadInBatches(world.refunds, (batch) => prisma.refund.createMany({ data: batch }));
}

function report(lines: string[]): void {
  process.stdout.write(`${lines.join('\n')}\n`);
}

async function main(): Promise<void> {
  const startedAt = performance.now();
  const seed = readSeed();
  const anchor = readAnchor();

  const { world, scenarios } = buildWorld(seed, anchor);

  const prisma = new PrismaClient();
  try {
    await clear(prisma);
    await load(prisma, world);
    const users = await upsertUsers(prisma, process.env.SEED_DEMO_PASSWORD ?? 'demo-analyst-2026');
    const manifest = buildManifest(seed, anchor, world, scenarios);
    await writeManifest(manifest);

    const failed = world.transactions.filter((t) => t.status === 'FAILED').length;
    report([
      '',
      `Seeded ai_risk_manager  (seed=${seed}, anchor=${anchor.toISOString()}, window=${VOLUMES.days}d)`,
      `  customers        ${world.customers.length}`,
      `  devices          ${world.devices.length}`,
      `  payment methods  ${world.paymentMethods.length}`,
      `  transactions     ${world.transactions.length}  (${((failed / world.transactions.length) * 100).toFixed(1)}% failed)`,
      `  disputes         ${world.disputes.length}`,
      `  refunds          ${world.refunds.length}`,
      `  demo users       ${users}`,
      `  scenarios        ${scenarios.map((entry) => entry.key).join(', ')}`,
      `  earliest         ${world.transactions[0]?.createdAt.toISOString() ?? 'n/a'}`,
      `  latest           ${world.transactions[world.transactions.length - 1]?.createdAt.toISOString() ?? 'n/a'}`,
      `  elapsed          ${((performance.now() - startedAt) / 1000).toFixed(1)}s`,
      '',
    ]);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});
