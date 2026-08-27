import 'server-only';
import { z } from 'zod';
import { db } from '@/lib/db';
import {
  RULES,
  compareRegistry,
  describeMismatch,
  type RuleConfig,
} from '@/domain/risk-engine/registry';
import { DomainError } from '@/lib/errors';

/**
 * The bridge between the rule code and the `Rule` table (Architecture.md §5).
 *
 * Seeding writes the code's definition; loading reads back whatever an operator has
 * tuned. The consistency check refuses to score against a drifted registry, because a
 * threshold tuned for a rule that no longer exists changes scores silently.
 */

/** Params are operator-editable JSON, so they are parsed, never trusted. */
const paramsSchema = z.record(z.string(), z.number());

export async function seedRuleTable(updatedBy = 'system'): Promise<number> {
  for (const rule of RULES) {
    await db.rule.upsert({
      where: { id: rule.id },
      create: {
        id: rule.id,
        name: rule.name,
        description: rule.description,
        category: rule.category,
        severity: rule.severity,
        weight: rule.weight,
        params: rule.params,
        enabled: true,
        version: 1,
        updatedBy,
      },
      // Name, description and category belong to the code; weight, params and enabled
      // belong to the operator, so an upsert must not overwrite their tuning.
      update: {
        name: rule.name,
        description: rule.description,
        category: rule.category,
        severity: rule.severity,
      },
    });
  }
  return RULES.length;
}

export async function assertRegistryMatchesDatabase(): Promise<void> {
  const rows = await db.rule.findMany({ select: { id: true } });
  const problem = describeMismatch(compareRegistry(rows.map((row) => row.id)));
  if (problem) throw new DomainError(problem);
}

export async function loadRuleConfig(): Promise<Map<string, RuleConfig>> {
  const rows = await db.rule.findMany({
    select: { id: true, enabled: true, weight: true, params: true },
  });

  const config = new Map<string, RuleConfig>();
  for (const row of rows) {
    const parsed = paramsSchema.safeParse(row.params);
    if (!parsed.success) {
      throw new DomainError(`Rule ${row.id} has params that are not a map of numbers`);
    }
    config.set(row.id, { enabled: row.enabled, weight: row.weight, params: parsed.data });
  }
  return config;
}
