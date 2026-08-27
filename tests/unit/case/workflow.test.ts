import { describe, expect, it } from 'vitest';
import {
  CASE_STATUSES,
  DECISION_ACTIONS,
  canTransition,
  caseId,
  isCaseId,
  nextStatuses,
  outcomeOf,
  requiresRationale,
  statusAfter,
} from '@/domain/case/workflow';

/**
 * The case workflow rules (PRD §6.7).
 *
 * Pure enough to test exhaustively, and worth testing exhaustively: these are the rules
 * that decide what a decision does to a case, and a wrong entry here would be invisible
 * in the UI and permanent in the audit trail.
 */

describe('decision outcomes', () => {
  it('maps every action to an outcome, and only escalation to none', () => {
    for (const action of DECISION_ACTIONS) {
      const outcome = outcomeOf(action);
      if (action === 'ESCALATE') {
        expect(outcome).toBeNull();
      } else {
        expect(outcome).not.toBeNull();
      }
    }
  });

  it('resolves the case on every action but escalation', () => {
    expect(statusAfter('APPROVE')).toBe('RESOLVED');
    expect(statusAfter('REJECT')).toBe('RESOLVED');
    expect(statusAfter('MARK_FALSE_POSITIVE')).toBe('RESOLVED');
    // Escalating hands the case on; it does not conclude it.
    expect(statusAfter('ESCALATE')).toBe('PENDING_DECISION');
  });

  it('requires a rationale exactly where the decision contradicts the analysis', () => {
    expect(requiresRationale('REJECT')).toBe(true);
    expect(requiresRationale('MARK_FALSE_POSITIVE')).toBe(true);
    expect(requiresRationale('APPROVE')).toBe(false);
    expect(requiresRationale('ESCALATE')).toBe(false);
  });
});

describe('status transitions', () => {
  it('never allows a case to skip from new straight to resolved', () => {
    expect(canTransition('NEW', 'RESOLVED')).toBe(false);
    expect(nextStatuses('NEW')).toEqual(['INVESTIGATING']);
  });

  it('allows a resolved case to be reopened, because corrections must be possible', () => {
    expect(canTransition('RESOLVED', 'INVESTIGATING')).toBe(true);
  });

  it('offers only transitions it also permits', () => {
    for (const from of CASE_STATUSES) {
      for (const to of nextStatuses(from)) {
        expect(canTransition(from, to)).toBe(true);
      }
    }
  });
});

describe('case identifiers', () => {
  it('formats as CASE-YYYY-NNNN, zero padded', () => {
    expect(caseId(2026, 1)).toBe('CASE-2026-0001');
    expect(caseId(2026, 137)).toBe('CASE-2026-0137');
    expect(isCaseId(caseId(2026, 1))).toBe(true);
  });

  it('does not widen past four digits until it has to', () => {
    expect(caseId(2026, 12_345)).toBe('CASE-2026-12345');
    expect(isCaseId('CASE-2026-12345')).toBe(true);
    expect(isCaseId('case-2026-0001')).toBe(false);
    expect(isCaseId('CASE-26-1')).toBe(false);
  });
});
