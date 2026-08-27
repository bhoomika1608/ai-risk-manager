import { describe, expect, it } from 'vitest';
import { FAIL_BURST, FAIL_RATE_SHIFT } from '@/domain/risk-engine/rules/failure';
import { CB_COHORT_RISK, CB_HISTORY } from '@/domain/risk-engine/rules/chargeback';
import { DAY, HOUR, MINUTE, NOW, baseline, context, series } from './context';

const failed = (count: number, gapMs = 5 * MINUTE) =>
  series(count, NOW, gapMs, { status: 'FAILED' });

describe('FAIL_BURST', () => {
  it('fires at four failures inside the window', () => {
    const attempts = failed(4);
    const signal = FAIL_BURST.evaluate(
      context({ transaction: attempts[3], recentTransactions: attempts }),
    );
    expect(signal?.observedValue).toBe(4);
    expect(signal?.threshold).toBe(4);
  });

  it('does not fire at three', () => {
    const attempts = failed(3);
    expect(
      FAIL_BURST.evaluate(context({ transaction: attempts[2], recentTransactions: attempts })),
    ).toBeNull();
  });

  it('does not count successful attempts', () => {
    const ok = series(8, NOW, MINUTE);
    expect(FAIL_BURST.evaluate(context({ transaction: ok[7], recentTransactions: ok }))).toBeNull();
  });

  it('does not fire when failures are spread beyond the window', () => {
    const spread = failed(6, 20 * MINUTE);
    expect(
      FAIL_BURST.evaluate(context({ transaction: spread[5], recentTransactions: spread })),
    ).toBeNull();
  });
});

describe('FAIL_RATE_SHIFT', () => {
  const dayOf = (failures: number, total: number) => [
    ...series(failures, new Date(NOW.getTime() - HOUR), 10 * MINUTE, { status: 'FAILED' }),
    ...series(total - failures, NOW, 10 * MINUTE),
  ];

  it('fires when the 24-hour rate exceeds the baseline by three sigma', () => {
    const attempts = dayOf(4, 6);
    const signal = FAIL_RATE_SHIFT.evaluate(
      context({ transaction: attempts[attempts.length - 1], recentTransactions: attempts }),
    );
    expect(signal?.baseline).toBe(0.04);
    expect(signal?.observedValue).toBeGreaterThan(0.13);
  });

  it('does not fire at an ordinary rate', () => {
    const attempts = dayOf(0, 10);
    expect(
      FAIL_RATE_SHIFT.evaluate(context({ transaction: attempts[9], recentTransactions: attempts })),
    ).toBeNull();
  });

  it('needs enough attempts before a rate means anything', () => {
    // One failure out of two is a 50% rate and tells you nothing.
    const attempts = dayOf(1, 2);
    expect(
      FAIL_RATE_SHIFT.evaluate(context({ transaction: attempts[1], recentTransactions: attempts })),
    ).toBeNull();
  });

  it('stays silent when the baseline sample is too thin', () => {
    const attempts = dayOf(4, 6);
    expect(
      FAIL_RATE_SHIFT.evaluate(
        context({
          transaction: attempts[attempts.length - 1],
          recentTransactions: attempts,
          customerFailureBaseline: baseline({ mean: 0.04, stdDev: 0.03, sampleSize: 1 }),
          portfolioFailureBaseline: baseline({ mean: 0.04, stdDev: 0.03, sampleSize: 1 }),
        }),
      ),
    ).toBeNull();
  });
});

describe('CB_HISTORY', () => {
  const disputes = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      id: `dsp_${index}`,
      transactionId: `txn_${index}`,
      amountPaise: 100_000n,
      reasonCode: 'FRAUD_CARD_NOT_PRESENT',
      openedAt: new Date(NOW.getTime() - 10 * DAY),
    }));

  it('fires above the chargeback ratio on a meaningful denominator', () => {
    const history = series(20, NOW, DAY);
    const signal = CB_HISTORY.evaluate(
      context({ transaction: history[19], recentTransactions: history, disputes: disputes(1) }),
    );
    expect(signal?.observedValue).toBeCloseTo(0.05, 5);
    expect(signal?.threshold).toBe(0.02);
  });

  it('does not fire below the ratio', () => {
    const history = series(80, NOW, HOUR);
    expect(
      CB_HISTORY.evaluate(
        context({ transaction: history[79], recentTransactions: history, disputes: disputes(1) }),
      ),
    ).toBeNull();
  });

  it('does not fire on a denominator too small to compute a rate from', () => {
    // One dispute against three payments is not a 33% chargeback rate in any useful sense.
    const history = series(3, NOW, DAY);
    expect(
      CB_HISTORY.evaluate(
        context({ transaction: history[2], recentTransactions: history, disputes: disputes(1) }),
      ),
    ).toBeNull();
  });

  it('does not fire without any dispute', () => {
    const history = series(20, NOW, DAY);
    expect(
      CB_HISTORY.evaluate(
        context({ transaction: history[19], recentTransactions: history, disputes: [] }),
      ),
    ).toBeNull();
  });

  it('counts disputes opened after the payment, because that is when they arrive', () => {
    const history = series(20, NOW, DAY);
    const scored = history[10]; // nine days before now, with eleven payments behind it
    const later = disputes(1).map((dispute) => ({
      ...dispute,
      openedAt: new Date(NOW.getTime() - DAY),
    }));
    if (!scored) throw new Error('missing fixture');

    // The dispute opened eight days after this payment. Asking whether one was already
    // open when it happened would make the rule permanently silent.
    expect(later[0]?.openedAt.getTime()).toBeGreaterThan(scored.createdAt.getTime());
    expect(
      CB_HISTORY.evaluate(
        context({ transaction: scored, recentTransactions: history, disputes: later }),
      ),
    ).not.toBeNull();
  });
});

describe('CB_COHORT_RISK', () => {
  const cohort = (count: number) => ({
    attribute: 'BIN_COUNTRY' as const,
    value: 'AE',
    disputeIds: Array.from({ length: count }, (_, index) => `dsp_${index}`),
    count,
    exposureWindow: { start: new Date(NOW.getTime() - 60 * DAY), end: NOW },
  });

  it('fires at three disputes sharing an attribute', () => {
    const signal = CB_COHORT_RISK.evaluate(context({ disputeCohort: cohort(3) }));
    expect(signal?.observedValue).toBe(3);
    expect(signal?.groupKey).toBe('BIN_COUNTRY:AE');
    expect(signal?.label).toContain('issuing country AE');
  });

  it('does not fire at two', () => {
    expect(CB_COHORT_RISK.evaluate(context({ disputeCohort: cohort(2) }))).toBeNull();
  });

  it('does not fire when the payment belongs to no cohort', () => {
    expect(CB_COHORT_RISK.evaluate(context({ disputeCohort: null }))).toBeNull();
  });

  it('grows more severe with a larger cluster', () => {
    const three = CB_COHORT_RISK.evaluate(context({ disputeCohort: cohort(3) }));
    const seven = CB_COHORT_RISK.evaluate(context({ disputeCohort: cohort(7) }));
    expect(seven?.normalizedSeverity).toBeGreaterThan(three?.normalizedSeverity ?? 1);
  });
});
