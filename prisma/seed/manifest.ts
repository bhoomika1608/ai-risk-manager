import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ScenarioManifestEntry, SeedWorld } from './types.ts';

/**
 * The scenario manifest is a seed-time artefact written for the acceptance tests.
 *
 * It exists precisely so that no marker has to be stored on the records themselves:
 * the database holds nothing that distinguishes a planted row from ordinary traffic,
 * and application code never reads this file (Rules.md §16.5).
 */

export interface SeedManifest {
  seed: number;
  anchor: string;
  generatedWith: {
    customers: number;
    devices: number;
    paymentMethods: number;
    transactions: number;
    disputes: number;
    refunds: number;
  };
  scenarios: ScenarioManifestEntry[];
}

export const MANIFEST_PATH = path.join(process.cwd(), 'prisma', 'seed-manifest.json');

export function buildManifest(
  seed: number,
  anchor: Date,
  world: SeedWorld,
  scenarios: ScenarioManifestEntry[],
): SeedManifest {
  return {
    seed,
    anchor: anchor.toISOString(),
    generatedWith: {
      customers: world.customers.length,
      devices: world.devices.length,
      paymentMethods: world.paymentMethods.length,
      transactions: world.transactions.length,
      disputes: world.disputes.length,
      refunds: world.refunds.length,
    },
    scenarios,
  };
}

export async function writeManifest(manifest: SeedManifest): Promise<void> {
  await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}
