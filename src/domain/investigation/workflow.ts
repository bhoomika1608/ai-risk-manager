/**
 * The investigation status workflow (PRD §6.5).
 *
 * Pure and dependency-free so it can be reasoned about and tested without the database,
 * and so the UI and the service both read the same table rather than each keeping their
 * own idea of what is allowed.
 */

export const INVESTIGATION_STATUSES = [
  'NEW',
  'INVESTIGATING',
  'PENDING_DECISION',
  'RESOLVED',
] as const;
export type InvestigationStatus = (typeof INVESTIGATION_STATUSES)[number];

export const INVESTIGATION_RESOLUTIONS = [
  'CONFIRMED_FRAUD',
  'FALSE_POSITIVE',
  'NO_ACTION',
] as const;
export type InvestigationResolution = (typeof INVESTIGATION_RESOLUTIONS)[number];

/**
 * A resolved investigation can be reopened — an analyst who resolved something in error
 * must be able to correct course — but nothing may skip from New straight to Resolved
 * without passing through review.
 */
const ALLOWED_TRANSITIONS: Record<InvestigationStatus, readonly InvestigationStatus[]> = {
  NEW: ['INVESTIGATING'],
  INVESTIGATING: ['PENDING_DECISION', 'NEW'],
  PENDING_DECISION: ['RESOLVED', 'INVESTIGATING'],
  RESOLVED: ['INVESTIGATING'],
};

export function canTransition(from: InvestigationStatus, to: InvestigationStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: InvestigationStatus): readonly InvestigationStatus[] {
  return ALLOWED_TRANSITIONS[from];
}

/** Resolving records an outcome; every other state carries none. */
export function requiresResolution(status: InvestigationStatus): boolean {
  return status === 'RESOLVED';
}
