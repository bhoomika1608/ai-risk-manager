/**
 * The case workflow and what a decision does to it (PRD §6.7, Architecture.md §14).
 *
 * Pure and dependency-free, so the service and the UI read one table rather than each
 * keeping a private idea of what is allowed, and so the rules can be tested without a
 * database.
 *
 * The central rule lives here: a decision *records* an outcome. It never carries out the
 * action it names. `APPROVE` means "approved for a human to act on", and nothing in this
 * codebase turns that into a block, a refund or a hold (Rules.md §0.3).
 */

export const CASE_STATUSES = ['NEW', 'INVESTIGATING', 'PENDING_DECISION', 'RESOLVED'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const CASE_RESOLUTIONS = ['CONFIRMED_FRAUD', 'FALSE_POSITIVE', 'NO_ACTION'] as const;
export type CaseResolution = (typeof CASE_RESOLUTIONS)[number];

export const DECISION_ACTIONS = ['APPROVE', 'REJECT', 'ESCALATE', 'MARK_FALSE_POSITIVE'] as const;
export type DecisionAction = (typeof DECISION_ACTIONS)[number];

/** Human-readable labels, kept beside the enum so the UI cannot invent its own. */
export const DECISION_LABELS: Record<DecisionAction, string> = {
  APPROVE: 'Approve',
  REJECT: 'Reject',
  ESCALATE: 'Escalate',
  MARK_FALSE_POSITIVE: 'False positive',
};

/**
 * A rationale is mandatory where the decision contradicts the analysis.
 *
 * Approving what was recommended is self-explanatory; rejecting it, or declaring the
 * whole finding wrong, is the thing a reviewer will later need explained. Requiring the
 * reason exactly there is what keeps the audit trail worth reading.
 */
export function requiresRationale(action: DecisionAction): boolean {
  return action === 'REJECT' || action === 'MARK_FALSE_POSITIVE';
}

export const RATIONALE_MIN_LENGTH = 10;
export const RATIONALE_MAX_LENGTH = 2_000;

/**
 * What a decision does to the case it was recorded against.
 *
 * `ESCALATE` deliberately does not resolve: escalating is handing the case to someone
 * more senior, not concluding it. Everything else closes the case with an outcome, and a
 * later decision can reopen it — see `statusAfter`.
 */
export function outcomeOf(action: DecisionAction): CaseResolution | null {
  switch (action) {
    case 'APPROVE':
      return 'CONFIRMED_FRAUD';
    case 'REJECT':
      return 'NO_ACTION';
    case 'MARK_FALSE_POSITIVE':
      return 'FALSE_POSITIVE';
    case 'ESCALATE':
      return null;
  }
}

export function statusAfter(action: DecisionAction): CaseStatus {
  return action === 'ESCALATE' ? 'PENDING_DECISION' : 'RESOLVED';
}

const ALLOWED_TRANSITIONS: Record<CaseStatus, readonly CaseStatus[]> = {
  NEW: ['INVESTIGATING'],
  INVESTIGATING: ['PENDING_DECISION', 'NEW'],
  PENDING_DECISION: ['RESOLVED', 'INVESTIGATING'],
  RESOLVED: ['INVESTIGATING'],
};

/** Manual status moves. Decisions bypass this table — `statusAfter` governs those. */
export function canTransition(from: CaseStatus, to: CaseStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: CaseStatus): readonly CaseStatus[] {
  return ALLOWED_TRANSITIONS[from];
}

/** `CASE-YYYY-NNNN` (Architecture.md §7). */
export function caseId(year: number, sequence: number): string {
  return `CASE-${year}-${String(sequence).padStart(4, '0')}`;
}

const CASE_ID_PATTERN = /^CASE-\d{4}-\d{4,}$/;

export function isCaseId(value: string): boolean {
  return CASE_ID_PATTERN.test(value);
}
