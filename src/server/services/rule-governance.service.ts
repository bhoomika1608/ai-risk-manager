import 'server-only';
import { z } from 'zod';
import { db } from '@/lib/db';
import { logger } from '@/lib/logger';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { getRule, RULES } from '@/domain/risk-engine/registry';
import { buildCustomerBaselines, buildEvaluationContext } from './scoring-context';
import { loadWorldIndex } from './scoring.service';
import { recordAuditEntry } from './audit.service';
import { MS_PER_DAY } from '@/domain/stats/windows';
import type { RuleDryRun, RuleEditInput } from '@/types/rules';

/**
 * Rule governance (PRD §6.9, Architecture.md §5).
 *
 * Two guarantees this module exists to hold:
 *
 *  - **An edit never rewrites history.** Tuning a threshold bumps the rule's version and
 *    writes an audit entry; it does not touch a single stored score or signal. A score is
 *    a statement about what the rules said at the time it was computed, and quietly
 *    restating the past is how a risk system loses the ability to explain itself.
 *  - **A dry-run mutates nothing.** It re-evaluates one rule over rebuilt context and
 *    returns counts. There is no write path in it at all.
 */

const DRY_RUN_WINDOW_DAYS = 7;

/** Params are operator-editable JSON, so they are parsed, never trusted. */
const paramsSchema = z.record(z.string(), z.number());

export async function updateRule(input: RuleEditInput): Promise<{ version: number }> {
  const note = input.changeNote.trim();
  if (note.length < 10) {
    throw new ValidationError('Say why this is changing, in at least ten characters.');
  }

  const definition = getRule(input.ruleId);
  const existing = await db.rule.findUnique({ where: { id: input.ruleId } });
  if (!definition || !existing) throw new NotFoundError(`rule ${input.ruleId} not found`);

  // A patch, not a replace: overrides are merged over what is stored, so omitting a
  // parameter leaves it alone rather than silently dropping it back to the default.
  const stored = paramsSchema.parse(existing.params);
  assertKnownParams(input.ruleId, input.params ?? {}, definition.params);
  const params = { ...definition.params, ...stored, ...(input.params ?? {}) };

  const weight = input.weight ?? existing.weight;
  if (weight < 0 || weight > 100) {
    throw new ValidationError('A weight must be between 0 and 100.');
  }

  const enabled = input.enabled ?? existing.enabled;
  const version = existing.version + 1;
  const at = new Date();

  await db.$transaction(async (tx) => {
    await tx.rule.update({
      where: { id: input.ruleId },
      data: { weight, params, enabled, version, updatedBy: input.actorId, updatedAt: at },
    });

    await recordAuditEntry(
      {
        actorId: input.actorId,
        action: 'RULE_UPDATED',
        entityType: 'RULE',
        entityId: input.ruleId,
        metadata: {
          version,
          note,
          // Before and after, so the trail explains itself without a second lookup.
          before: { weight: existing.weight, enabled: existing.enabled, params: existing.params },
          after: { weight, enabled, params },
        },
      },
      tx,
    );
  });

  logger.info('rule updated', { ruleId: input.ruleId, version, actorId: input.actorId });
  return { version };
}

/**
 * Every supplied parameter must be one the rule actually reads, and must be a number.
 *
 * An unknown key would be stored, ignored by the engine and displayed as though it were
 * doing something — a threshold an operator believes they have tuned but which has no
 * effect is worse than no editor at all. Omission is fine: the caller merges over what is
 * already stored, so a partial override is a partial override.
 */
function assertKnownParams(
  ruleId: string,
  params: Record<string, number>,
  expected: Record<string, number>,
): void {
  const allowed = new Set(Object.keys(expected));

  for (const [key, value] of Object.entries(params)) {
    if (!allowed.has(key)) {
      throw new ValidationError(`${ruleId} has no parameter named ${key}.`);
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new ValidationError(`${ruleId} needs a number for ${key}.`);
    }
  }
}

/**
 * "This change would have fired N times in the last 7 days instead of M."
 *
 * The current count is read from stored signals rather than recomputed, so the baseline is
 * literally what the product did. Only the proposed side is re-evaluated, against context
 * rebuilt exactly the way the scoring pass builds it — a preview computed a different way
 * from the real thing would be worse than no preview.
 *
 * Nothing here writes. The rule's stored params are not touched, and no score or signal is
 * created, updated or deleted.
 */
export async function dryRunRule(input: {
  ruleId: string;
  params: Record<string, number>;
  enabled?: boolean;
}): Promise<RuleDryRun> {
  const startedAt = performance.now();
  const definition = getRule(input.ruleId);
  if (!definition) throw new NotFoundError(`rule ${input.ruleId} not found`);

  assertKnownParams(input.ruleId, input.params, definition.params);

  const index = await loadWorldIndex();
  const transactions = [...index.transactionsByCustomer.values()].flat();
  const first = transactions[0];
  if (!first) {
    return emptyDryRun(input.ruleId, definition.params, input.params, startedAt);
  }

  // The same "as of" the scoring pass uses: the newest transaction, so the preview is
  // reproducible rather than drifting with the wall clock.
  const asOf = transactions.reduce(
    (latest, txn) => (txn.createdAt > latest ? txn.createdAt : latest),
    first.createdAt,
  );
  const windowStart = new Date(asOf.getTime() - DRY_RUN_WINDOW_DAYS * MS_PER_DAY);

  const currentFires = await db.signal.count({
    where: { ruleId: input.ruleId, transaction: { createdAt: { gte: windowStart } } },
  });

  let proposedFires = 0;
  let evaluated = 0;

  if (input.enabled !== false) {
    for (const history of index.transactionsByCustomer.values()) {
      for (const transaction of history) {
        if (transaction.createdAt < windowStart) continue;

        const customerBaselines = buildCustomerBaselines(
          history.filter((candidate) => candidate.createdAt < transaction.createdAt),
          transaction.createdAt,
        );
        const context = buildEvaluationContext({
          transaction,
          index,
          customerBaselines,
          now: asOf,
        });
        if (!context) continue;

        evaluated += 1;
        if (definition.evaluate(context, { ...definition.params, ...input.params })) {
          proposedFires += 1;
        }
      }
    }
  }

  return {
    ruleId: input.ruleId,
    windowDays: DRY_RUN_WINDOW_DAYS,
    windowStart: windowStart.toISOString(),
    windowEnd: asOf.toISOString(),
    transactionsEvaluated: evaluated,
    currentFires,
    proposedFires,
    currentParams: definition.params,
    proposedParams: input.params,
    computedInMs: Math.round(performance.now() - startedAt),
  };
}

function emptyDryRun(
  ruleId: string,
  currentParams: Record<string, number>,
  proposedParams: Record<string, number>,
  startedAt: number,
): RuleDryRun {
  const now = new Date().toISOString();
  return {
    ruleId,
    windowDays: DRY_RUN_WINDOW_DAYS,
    windowStart: now,
    windowEnd: now,
    transactionsEvaluated: 0,
    currentFires: 0,
    proposedFires: 0,
    currentParams,
    proposedParams,
    computedInMs: Math.round(performance.now() - startedAt),
  };
}

/** The registry's own count, so a caller can assert the table and the code agree. */
export function ruleCount(): number {
  return RULES.length;
}
