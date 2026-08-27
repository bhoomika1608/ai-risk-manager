import type { AlertSeverity } from '@/types';

/**
 * DTOs for the case surfaces (PRD §6.7). Prisma models never cross into the view layer
 * (Rules.md §3), so everything a case page renders is defined here.
 */

export {
  CASE_STATUSES,
  CASE_RESOLUTIONS,
  DECISION_ACTIONS,
  DECISION_LABELS,
  RATIONALE_MIN_LENGTH,
  RATIONALE_MAX_LENGTH,
  requiresRationale,
} from '@/domain/case/workflow';

import type { CaseResolution, CaseStatus, DecisionAction } from '@/domain/case/workflow';
export type { CaseStatus, CaseResolution, DecisionAction };

export interface CaseListItem {
  id: string;
  severity: AlertSeverity;
  status: CaseStatus;
  resolution: CaseResolution | null;
  subjectType: string;
  subjectId: string;
  reason: string;
  assignee: { id: string; name: string } | null;
  createdBy: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
  /** Whole days since creation; the case board sorts and colours by age. */
  ageDays: number;
  decisionCount: number;
}

/**
 * The frozen evidence a case was opened on, projected for display.
 *
 * What is *stored* is the whole evidence pack; this is the reading of it. `hash` is the
 * pack's own hash, which is what lets a reviewer prove the bundle they are reading is the
 * one the decision was taken against, even after the data has since been rescored
 * (Phases.md Phase 8 acceptance).
 */
export interface EvidenceBundleView {
  hash: string;
  createdAt: string;
  scope: { type: string; id: string };
  window: { start: string; end: string; label: string };
  metrics: Array<{ key: string; label: string; display: string }>;
  signals: Array<{
    ruleId: string;
    ruleName: string;
    label: string;
    observedValue: number;
    threshold: number;
    baseline: number | null;
    /** How many payments this finding fired on. One finding that recurred, not n findings. */
    fires: number;
  }>;
  transactions: Array<{
    id: string;
    amount: string;
    status: string;
    createdAt: string;
    score: number | null;
  }>;
  alerts: Array<{ id: string; title: string; severity: string }>;
  customerIds: string[];
  deviceIds: string[];
}

export interface DecisionRecord {
  id: string;
  action: DecisionAction;
  rationale: string;
  actor: { id: string; name: string; role: string };
  createdAt: string;
  /** Present when the decision was taken against a recorded AI recommendation. */
  aiRecommendationId: string | null;
  /** True for every decision but the most recent — superseded, never edited away. */
  superseded: boolean;
}

export interface CaseNoteRecord {
  id: string;
  body: string;
  author: { id: string; name: string };
  createdAt: string;
}

/** One line of the case's history, whatever kind of event produced it. */
export type CaseEventKind = 'AUDIT' | 'DECISION' | 'NOTE' | 'AI_GENERATION';

export interface CaseEvent {
  id: string;
  kind: CaseEventKind;
  action: string;
  actorName: string | null;
  createdAt: string;
  detail: string;
  /** Model, prompt version and evidence hash, on AI events only. */
  provenance: { model: string; promptVersion: string; evidenceHash: string } | null;
}

export interface CaseDetail extends CaseListItem {
  alertId: string | null;
  bundle: EvidenceBundleView | null;
  decisions: DecisionRecord[];
  notes: CaseNoteRecord[];
  events: CaseEvent[];
}

export interface CaseBoardColumn {
  status: CaseStatus;
  cases: CaseListItem[];
}

/** Feeds the Phase 9 rules governance view; computed here because Phase 8 records it. */
export interface FalsePositiveCount {
  ruleId: string;
  ruleName: string;
  falsePositives: number;
  totalCases: number;
}
