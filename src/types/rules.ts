import type { RuleCategory, RuleSeverity } from '@/domain/risk-engine/types';

/**
 * DTOs for the rules governance surface (PRD §6.9). Prisma models never cross into the
 * view layer (Rules.md §3).
 */

export interface RuleListItem {
  id: string;
  name: string;
  /** Plain English, from the rule definition — the same text the engine ships with. */
  description: string;
  category: RuleCategory;
  severity: RuleSeverity;
  weight: number;
  params: Record<string, number>;
  /** The parameter values the code ships with, so a reader can see what has been tuned. */
  defaultParams: Record<string, number>;
  enabled: boolean;
  version: number;
  updatedBy: string | null;
  updatedAt: string;
  /** How often this rule fired in the last seven days of the dataset. */
  fires7d: number;
  /** Cases whose frozen evidence carried this rule, and how many a human overturned. */
  casesSeen: number;
  falsePositives: number;
}

export interface RuleEditInput {
  ruleId: string;
  actorId: string;
  changeNote: string;
  weight?: number;
  params?: Record<string, number>;
  enabled?: boolean;
}

/** The impact preview. Counts only — a dry-run writes nothing. */
export interface RuleDryRun {
  ruleId: string;
  windowDays: number;
  windowStart: string;
  windowEnd: string;
  transactionsEvaluated: number;
  currentFires: number;
  proposedFires: number;
  currentParams: Record<string, number>;
  proposedParams: Record<string, number>;
  computedInMs: number;
}

export interface RuleChange {
  id: string;
  version: number;
  note: string;
  actorName: string | null;
  createdAt: string;
  summary: string;
}
