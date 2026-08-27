import 'server-only';
import { db } from '@/lib/db';
import { requireRole } from '@/server/auth/guard';
import { listAuditTrail } from '@/server/services/audit.service';
import { falsePositiveCountsByRule } from '@/server/services/case.service';
import { getRule, RULES } from '@/domain/risk-engine/registry';
import { MS_PER_DAY } from '@/domain/stats/windows';
import { NotFoundError } from '@/lib/errors';
import type { RuleChange, RuleListItem } from '@/types/rules';
import type { RuleCategory, RuleSeverity } from '@/domain/risk-engine/types';

/**
 * The rules read model (PRD §6.9).
 *
 * Name, description, category and severity come from the **code**, not the row: they are
 * properties of the implementation, and reading them from a table an operator can edit
 * would let the description drift away from what the rule actually does. Weight, params
 * and enabled come from the row, because those are the operator's to tune.
 */

const FIRE_WINDOW_DAYS = 7;

export async function listRules(): Promise<RuleListItem[]> {
  await requireRole('VIEWER');

  const [rows, newest, falsePositives] = await Promise.all([
    db.rule.findMany({ orderBy: { id: 'asc' } }),
    db.transaction.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    falsePositiveCountsByRule(),
  ]);

  // Counted against the dataset's own newest day rather than the wall clock, so the
  // figure does not decay to zero as a seeded demo ages (NFR-6).
  const since = new Date(
    (newest?.createdAt.getTime() ?? Date.now()) - FIRE_WINDOW_DAYS * MS_PER_DAY,
  );
  const fires = await db.signal.groupBy({
    by: ['ruleId'],
    where: { transaction: { createdAt: { gte: since } } },
    _count: true,
  });

  const firesById = new Map(fires.map((row) => [row.ruleId, row._count]));
  const overturnedById = new Map(falsePositives.map((row) => [row.ruleId, row]));

  return rows.flatMap((row) => {
    const definition = getRule(row.id);
    // A row with no definition cannot be described honestly, so it is not shown at all.
    // `assertRegistryMatchesDatabase` is what turns that into a loud failure at boot.
    if (!definition) return [];

    const overturned = overturnedById.get(row.id);

    return [
      {
        id: row.id,
        name: definition.name,
        description: definition.description,
        category: definition.category satisfies RuleCategory,
        severity: definition.severity satisfies RuleSeverity,
        weight: row.weight,
        params: asNumbers(row.params),
        defaultParams: definition.params,
        enabled: row.enabled,
        version: row.version,
        updatedBy: row.updatedBy,
        updatedAt: row.updatedAt.toISOString(),
        fires7d: firesById.get(row.id) ?? 0,
        casesSeen: overturned?.totalCases ?? 0,
        falsePositives: overturned?.falsePositives ?? 0,
      },
    ];
  });
}

export async function getRuleDetail(
  ruleId: string,
): Promise<{ rule: RuleListItem; changes: RuleChange[] }> {
  const rules = await listRules();
  const rule = rules.find((candidate) => candidate.id === ruleId);
  if (!rule) throw new NotFoundError(`rule ${ruleId} not found`);

  return { rule, changes: await listRuleChanges(ruleId) };
}

/** Every edit ever made to a rule, newest first. Append-only, like every other trail. */
export async function listRuleChanges(ruleId: string): Promise<RuleChange[]> {
  const entries = await listAuditTrail('RULE', ruleId, 50);

  return entries.map((entry) => {
    const metadata = (entry.metadata ?? {}) as {
      version?: number;
      note?: string;
      before?: { weight?: number; enabled?: boolean; params?: Record<string, number> };
      after?: { weight?: number; enabled?: boolean; params?: Record<string, number> };
    };

    return {
      id: entry.id,
      version: metadata.version ?? 0,
      note: metadata.note ?? '',
      actorName: entry.actorName,
      createdAt: entry.createdAt,
      summary: describeChange(metadata.before, metadata.after),
    };
  });
}

function describeChange(
  before: { weight?: number; enabled?: boolean; params?: Record<string, number> } | undefined,
  after: { weight?: number; enabled?: boolean; params?: Record<string, number> } | undefined,
): string {
  if (!before || !after) return '';
  const parts: string[] = [];

  if (before.enabled !== after.enabled) {
    parts.push(after.enabled ? 'enabled' : 'disabled');
  }
  if (before.weight !== after.weight) {
    parts.push(`weight ${before.weight} → ${after.weight}`);
  }
  for (const [key, value] of Object.entries(after.params ?? {})) {
    const previous = before.params?.[key];
    if (previous !== value) parts.push(`${key} ${previous ?? '—'} → ${value}`);
  }

  return parts.join(' · ');
}

function asNumbers(value: unknown): Record<string, number> {
  if (typeof value !== 'object' || value === null) return {};
  const out: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'number' && Number.isFinite(entry)) out[key] = entry;
  }
  return out;
}

/** The registry as the code defines it, for surfaces that need it without a database read. */
export function ruleRegistry() {
  return RULES;
}
