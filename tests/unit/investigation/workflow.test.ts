import { describe, expect, it } from 'vitest';
import {
  INVESTIGATION_RESOLUTIONS,
  INVESTIGATION_STATUSES,
  canTransition,
  nextStatuses,
  requiresResolution,
  type InvestigationStatus,
} from '@/domain/investigation/workflow';

/** The workflow from PRD §6.5: New → Investigating → Pending Decision → Resolved. */
describe('investigation workflow', () => {
  it('offers the documented statuses and resolutions', () => {
    expect(INVESTIGATION_STATUSES).toEqual([
      'NEW',
      'INVESTIGATING',
      'PENDING_DECISION',
      'RESOLVED',
    ]);
    expect(INVESTIGATION_RESOLUTIONS).toEqual(['CONFIRMED_FRAUD', 'FALSE_POSITIVE', 'NO_ACTION']);
  });

  it('walks the happy path one step at a time', () => {
    expect(canTransition('NEW', 'INVESTIGATING')).toBe(true);
    expect(canTransition('INVESTIGATING', 'PENDING_DECISION')).toBe(true);
    expect(canTransition('PENDING_DECISION', 'RESOLVED')).toBe(true);
  });

  it('refuses to skip review', () => {
    // Resolving straight from New would record an outcome nobody examined.
    expect(canTransition('NEW', 'RESOLVED')).toBe(false);
    expect(canTransition('NEW', 'PENDING_DECISION')).toBe(false);
    expect(canTransition('INVESTIGATING', 'RESOLVED')).toBe(false);
  });

  it('allows an investigation to be reopened', () => {
    expect(canTransition('RESOLVED', 'INVESTIGATING')).toBe(true);
    expect(canTransition('PENDING_DECISION', 'INVESTIGATING')).toBe(true);
    expect(canTransition('INVESTIGATING', 'NEW')).toBe(true);
  });

  it('never allows a status to transition to itself', () => {
    for (const status of INVESTIGATION_STATUSES) {
      expect(canTransition(status, status), status).toBe(false);
    }
  });

  it('only offers transitions it permits', () => {
    for (const from of INVESTIGATION_STATUSES) {
      for (const to of nextStatuses(from)) {
        expect(canTransition(from, to), `${from} -> ${to}`).toBe(true);
      }
      const offered = new Set<InvestigationStatus>(nextStatuses(from));
      for (const to of INVESTIGATION_STATUSES) {
        if (!offered.has(to)) expect(canTransition(from, to), `${from} -> ${to}`).toBe(false);
      }
    }
  });

  it('requires an outcome only when resolving', () => {
    expect(requiresResolution('RESOLVED')).toBe(true);
    for (const status of INVESTIGATION_STATUSES) {
      if (status !== 'RESOLVED') expect(requiresResolution(status), status).toBe(false);
    }
  });

  it('leaves every status reachable from the start', () => {
    const reached = new Set<InvestigationStatus>(['NEW']);
    let changed = true;
    while (changed) {
      changed = false;
      for (const status of [...reached]) {
        for (const next of nextStatuses(status)) {
          if (!reached.has(next)) {
            reached.add(next);
            changed = true;
          }
        }
      }
    }
    expect([...reached].sort()).toEqual([...INVESTIGATION_STATUSES].sort());
  });
});
