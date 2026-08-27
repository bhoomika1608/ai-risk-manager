import { describe, expect, it } from 'vitest';
import {
  RULES,
  compareRegistry,
  describeMismatch,
  evaluateAll,
  getRule,
  ruleIds,
  weightLookup,
} from '@/domain/risk-engine/registry';
import { MINUTE, NOW, context, series } from './context';

/** Weights are fixed in Architecture.md §5; a silent change would rewrite every score. */
const PUBLISHED_WEIGHTS: Record<string, number> = {
  VEL_BURST_10M: 18,
  VEL_DAILY_SPIKE: 12,
  AMT_DEVIATION: 16,
  AMT_CLUSTER_SMALL: 20,
  DEV_NEW_HIGH_VALUE: 22,
  DEV_SHARED_MULTI_CUST: 24,
  NET_LINKED_CLUSTER: 20,
  GEO_MISMATCH: 12,
  GEO_IMPOSSIBLE_TRAVEL: 22,
  PM_NEW_METHOD_HIGH_VALUE: 10,
  FAIL_BURST: 16,
  FAIL_RATE_SHIFT: 12,
  CB_HISTORY: 20,
  CB_COHORT_RISK: 18,
};

describe('rule set v1', () => {
  it('contains exactly the fourteen documented rules at their published weights', () => {
    expect(RULES).toHaveLength(14);
    for (const rule of RULES) {
      expect(PUBLISHED_WEIGHTS[rule.id], `weight of ${rule.id}`).toBe(rule.weight);
    }
    expect(ruleIds().sort()).toEqual(Object.keys(PUBLISHED_WEIGHTS).sort());
  });

  it('gives every rule a plain-English description a non-engineer can read', () => {
    for (const rule of RULES) {
      expect(rule.description.length, rule.id).toBeGreaterThan(40);
      expect(rule.description, rule.id).toMatch(/[.!]$/);
      // The description is rendered verbatim in the UI, so no identifiers in it.
      expect(rule.description, rule.id).not.toMatch(/[A-Z]{3,}_[A-Z]/);
    }
  });

  it('keeps every threshold in params rather than inside evaluate', () => {
    for (const rule of RULES) {
      expect(Object.keys(rule.params).length, rule.id).toBeGreaterThan(0);
      for (const [key, value] of Object.entries(rule.params)) {
        expect(typeof value, `${rule.id}.${key}`).toBe('number');
      }
    }
  });

  it('resolves rules by id', () => {
    expect(getRule('VEL_BURST_10M')?.name).toBe('Transaction burst in 10 minutes');
    expect(getRule('NOPE')).toBeUndefined();
  });
});

describe('weightLookup', () => {
  it('prefers a tuned weight over the code default', () => {
    expect(weightLookup(new Map())('AMT_DEVIATION')).toBe(16);
    expect(weightLookup(new Map([['AMT_DEVIATION', 30]]))('AMT_DEVIATION')).toBe(30);
    expect(weightLookup(new Map())('UNKNOWN')).toBe(0);
  });
});

describe('registry consistency check', () => {
  it('passes when code and database agree', () => {
    expect(describeMismatch(compareRegistry(ruleIds()))).toBeNull();
  });

  it('reports a rule missing from the database', () => {
    const problem = describeMismatch(
      compareRegistry(ruleIds().filter((id) => id !== 'CB_HISTORY')),
    );
    expect(problem).toContain('CB_HISTORY');
    expect(problem).toContain('missing from the Rule table');
  });

  it('reports a database rule with no implementation', () => {
    const problem = describeMismatch(compareRegistry([...ruleIds(), 'GHOST_RULE']));
    expect(problem).toContain('GHOST_RULE');
    expect(problem).toContain('not in code');
  });
});

describe('evaluateAll', () => {
  it('skips rules the operator has disabled', () => {
    const usage = {
      deviceId: 'dev_7f31',
      firstSeenAt: new Date(),
      distinctCustomers7d: 5,
      distinctCustomerIds: ['a', 'b', 'c', 'd', 'e'],
    };
    const enabled = evaluateAll(context({ deviceUsage: usage }), new Map());
    expect(enabled.some((signal) => signal.ruleId === 'DEV_SHARED_MULTI_CUST')).toBe(true);

    const disabled = evaluateAll(
      context({ deviceUsage: usage }),
      new Map([['DEV_SHARED_MULTI_CUST', { enabled: false, weight: 24, params: {} }]]),
    );
    expect(disabled.some((signal) => signal.ruleId === 'DEV_SHARED_MULTI_CUST')).toBe(false);
  });

  it('applies a tuned threshold from the database', () => {
    const usage = {
      deviceId: 'dev_7f31',
      firstSeenAt: new Date(),
      distinctCustomers7d: 2,
      distinctCustomerIds: ['a', 'b'],
    };
    expect(
      evaluateAll(context({ deviceUsage: usage }), new Map()).some(
        (s) => s.ruleId === 'DEV_SHARED_MULTI_CUST',
      ),
    ).toBe(false);

    const tuned = evaluateAll(
      context({ deviceUsage: usage }),
      new Map([
        ['DEV_SHARED_MULTI_CUST', { enabled: true, weight: 24, params: { minCustomers: 2 } }],
      ]),
    );
    expect(tuned.some((signal) => signal.ruleId === 'DEV_SHARED_MULTI_CUST')).toBe(true);
  });

  it('emits each evidence reference at most once', () => {
    // Several rules legitimately list the subject transaction and then a window of
    // related ones that already contains it — VEL_BURST_10M and FAIL_BURST both do. A
    // repeated identifier carries no information, and it collides with the React key that
    // names the record, so the engine deduplicates on the way out.
    const burst = series(9, new Date(NOW.getTime() - 2 * MINUTE), MINUTE);
    const signals = evaluateAll(
      context({
        recentTransactions: burst,
        deviceUsage: {
          deviceId: 'dev_7f31',
          firstSeenAt: new Date(),
          distinctCustomers7d: 4,
          distinctCustomerIds: ['a', 'b', 'c', 'd'],
        },
      }),
      new Map(),
    );

    expect(signals.length).toBeGreaterThan(0);
    for (const signal of signals) {
      expect(
        new Set(signal.evidenceRefs).size,
        `${signal.ruleId} repeated an evidence reference`,
      ).toBe(signal.evidenceRefs.length);
    }
  });

  it('returns nothing for an unremarkable payment', () => {
    expect(evaluateAll(context(), new Map())).toEqual([]);
  });

  it('gives every emitted signal a complete decomposition', () => {
    const signals = evaluateAll(
      context({
        deviceUsage: {
          deviceId: 'dev_7f31',
          firstSeenAt: new Date(),
          distinctCustomers7d: 4,
          distinctCustomerIds: ['a', 'b', 'c', 'd'],
        },
      }),
      new Map(),
    );

    expect(signals.length).toBeGreaterThan(0);
    for (const signal of signals) {
      expect(signal.normalizedSeverity).toBeGreaterThanOrEqual(0);
      expect(signal.normalizedSeverity).toBeLessThanOrEqual(1);
      expect(Number.isFinite(signal.observedValue)).toBe(true);
      expect(Number.isFinite(signal.threshold)).toBe(true);
      expect(signal.label.length).toBeGreaterThan(0);
      expect(signal.evidenceRefs.length).toBeGreaterThan(0);
    }
  });
});
