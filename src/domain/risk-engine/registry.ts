import { AMT_CLUSTER_SMALL, AMT_DEVIATION } from './rules/amount';
import { CB_COHORT_RISK, CB_HISTORY } from './rules/chargeback';
import { DEV_NEW_HIGH_VALUE, DEV_SHARED_MULTI_CUST, NET_LINKED_CLUSTER } from './rules/device';
import { FAIL_BURST, FAIL_RATE_SHIFT } from './rules/failure';
import { GEO_IMPOSSIBLE_TRAVEL, GEO_MISMATCH } from './rules/geo';
import { PM_NEW_METHOD_HIGH_VALUE } from './rules/payment-method';
import { VEL_BURST_10M, VEL_DAILY_SPIKE } from './rules/velocity';
import type { EvaluationContext, RuleDefinition, SignalResult } from './types';

/**
 * Rule set v1 (Architecture.md §5).
 *
 * The code is the implementation; the `Rule` table is the configuration. The registry is
 * the bridge, and `assertRegistryMatches` refuses to run if the two have drifted — a
 * threshold tuned in the database against a rule that no longer exists would silently
 * change scores.
 */
export const RULES: readonly RuleDefinition[] = [
  VEL_BURST_10M,
  VEL_DAILY_SPIKE,
  AMT_DEVIATION,
  AMT_CLUSTER_SMALL,
  DEV_NEW_HIGH_VALUE,
  DEV_SHARED_MULTI_CUST,
  NET_LINKED_CLUSTER,
  GEO_MISMATCH,
  GEO_IMPOSSIBLE_TRAVEL,
  PM_NEW_METHOD_HIGH_VALUE,
  FAIL_BURST,
  FAIL_RATE_SHIFT,
  CB_HISTORY,
  CB_COHORT_RISK,
] as const;

const RULES_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

export function getRule(ruleId: string): RuleDefinition | undefined {
  return RULES_BY_ID.get(ruleId);
}

export function ruleIds(): string[] {
  return RULES.map((rule) => rule.id);
}

/** Weights come from the database so a tuned weight takes effect without a redeploy. */
export function weightLookup(overrides: ReadonlyMap<string, number>): (ruleId: string) => number {
  return (ruleId) => overrides.get(ruleId) ?? RULES_BY_ID.get(ruleId)?.weight ?? 0;
}

export interface RegistryMismatch {
  missingInDatabase: string[];
  missingInCode: string[];
}

export function compareRegistry(databaseRuleIds: readonly string[]): RegistryMismatch {
  const inDatabase = new Set(databaseRuleIds);
  return {
    missingInDatabase: ruleIds().filter((id) => !inDatabase.has(id)),
    missingInCode: databaseRuleIds.filter((id) => !RULES_BY_ID.has(id)),
  };
}

export function describeMismatch(mismatch: RegistryMismatch): string | null {
  const problems: string[] = [];
  if (mismatch.missingInDatabase.length > 0) {
    problems.push(`missing from the Rule table: ${mismatch.missingInDatabase.join(', ')}`);
  }
  if (mismatch.missingInCode.length > 0) {
    problems.push(
      `present in the Rule table but not in code: ${mismatch.missingInCode.join(', ')}`,
    );
  }
  return problems.length > 0 ? `Rule registry mismatch — ${problems.join('; ')}` : null;
}

/** Per-rule configuration resolved from the Rule table. */
export interface RuleConfig {
  enabled: boolean;
  weight: number;
  params: Record<string, number>;
}

/**
 * Evaluates every enabled rule against one transaction, using the tuned configuration
 * where the database supplies one and the rule's own defaults otherwise.
 *
 * Errors are not caught here: a rule that throws is a defect, and swallowing it would
 * silently lower a risk score (Rules.md §10).
 */
export function evaluateAll(
  context: EvaluationContext,
  config: ReadonlyMap<string, RuleConfig>,
): SignalResult[] {
  const signals: SignalResult[] = [];
  for (const rule of RULES) {
    const tuned = config.get(rule.id);
    if (tuned && !tuned.enabled) continue;
    const params = tuned ? { ...rule.params, ...tuned.params } : rule.params;
    const signal = rule.evaluate(context, params);
    if (signal) signals.push({ ...signal, evidenceRefs: distinctRefs(signal.evidenceRefs) });
  }
  return signals;
}

/**
 * Evidence refs name a *set* of records, so a repeated identifier carries no information.
 *
 * Several rules legitimately list the subject transaction and then a window of related
 * ones that already contains it — `VEL_BURST_10M` and `FAIL_BURST` both do. Deduplicating
 * once here rather than in fourteen rule bodies keeps the invariant with the engine, where
 * it belongs, and stops a duplicate reaching the signal row, the evidence chips or the
 * citable set the AI grounds against.
 *
 * Order is preserved, so the subject stays first and the chip list still reads
 * subject-then-context.
 */
function distinctRefs(refs: readonly string[]): string[] {
  return [...new Set(refs)];
}
