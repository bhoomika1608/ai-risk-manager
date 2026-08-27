import { describe, expect, it } from 'vitest';
import { VEL_BURST_10M, VEL_DAILY_SPIKE } from '@/domain/risk-engine/rules/velocity';
import { AMT_CLUSTER_SMALL, AMT_DEVIATION } from '@/domain/risk-engine/rules/amount';
import { DAY, MINUTE, NOW, baseline, context, series, txn } from './context';

describe('VEL_BURST_10M', () => {
  const burst = (count: number) => series(count, NOW, MINUTE);

  it('fires on a burst at or above the threshold', () => {
    const attempts = burst(5);
    const signal = VEL_BURST_10M.evaluate(
      context({ transaction: attempts[4], recentTransactions: attempts }),
    );
    expect(signal?.ruleId).toBe('VEL_BURST_10M');
    expect(signal?.observedValue).toBe(5);
    expect(signal?.threshold).toBe(5);
    expect(signal?.normalizedSeverity).toBeGreaterThan(0);
    expect(signal?.evidenceRefs.length).toBeGreaterThan(0);
  });

  it('does not fire one below the threshold', () => {
    const attempts = burst(4);
    expect(
      VEL_BURST_10M.evaluate(context({ transaction: attempts[3], recentTransactions: attempts })),
    ).toBeNull();
  });

  it('does not fire when the same count is spread beyond the window', () => {
    const spread = series(6, NOW, 5 * MINUTE);
    expect(
      VEL_BURST_10M.evaluate(context({ transaction: spread[5], recentTransactions: spread })),
    ).toBeNull();
  });

  it('scales severity with the size of the burst', () => {
    const small = burst(5);
    const large = series(30, NOW, 10_000);
    const a = VEL_BURST_10M.evaluate(context({ transaction: small[4], recentTransactions: small }));
    const b = VEL_BURST_10M.evaluate(
      context({ transaction: large[29], recentTransactions: large }),
    );
    expect(b?.normalizedSeverity).toBeGreaterThan(a?.normalizedSeverity ?? 1);
    expect(b?.normalizedSeverity).toBeLessThanOrEqual(1);
  });

  it('ignores attempts made after the transaction being scored', () => {
    const attempts = burst(5);
    const earliest = attempts[0];
    // Judged at its own moment, the first attempt has no burst behind it.
    expect(
      VEL_BURST_10M.evaluate(context({ transaction: earliest, recentTransactions: attempts })),
    ).toBeNull();
  });

  it('honours a tuned threshold', () => {
    const attempts = burst(4);
    const signal = VEL_BURST_10M.evaluate(
      context({ transaction: attempts[3], recentTransactions: attempts }),
      { ...VEL_BURST_10M.params, minAttempts: 3 },
    );
    expect(signal).not.toBeNull();
  });
});

describe('VEL_DAILY_SPIKE', () => {
  it('fires above the baseline plus three sigma', () => {
    const day = series(6, NOW, 60 * MINUTE);
    const signal = VEL_DAILY_SPIKE.evaluate(
      context({ transaction: day[5], recentTransactions: day }),
    );
    expect(signal?.observedValue).toBe(6);
    expect(signal?.baseline).toBe(1);
    expect(signal?.threshold).toBeCloseTo(2.5, 5);
  });

  it('does not fire at the threshold boundary', () => {
    // Baseline 1 + 3 x 0.5 = 2.5, so two transactions is below the line.
    const day = series(2, NOW, 60 * MINUTE);
    expect(
      VEL_DAILY_SPIKE.evaluate(context({ transaction: day[1], recentTransactions: day })),
    ).toBeNull();
  });

  it('stays silent when the baseline sample is too thin to trust', () => {
    const day = series(9, NOW, 60 * MINUTE);
    expect(
      VEL_DAILY_SPIKE.evaluate(
        context({
          transaction: day[8],
          recentTransactions: day,
          customerCountBaseline: baseline({ mean: 1, stdDev: 0.5, sampleSize: 2 }),
          portfolioCountBaseline: baseline({ mean: 1, stdDev: 0.5, sampleSize: 2 }),
        }),
      ),
    ).toBeNull();
  });
});

describe('AMT_DEVIATION', () => {
  it('fires at three standard deviations above the customer average', () => {
    const signal = AMT_DEVIATION.evaluate(context({ transaction: txn({ amountPaise: 160_000n }) }));
    expect(signal?.observedValue).toBe(160_000);
    expect(signal?.baseline).toBe(100_000);
    expect(signal?.label).toContain("customer's");
  });

  it('does not fire just below three sigma', () => {
    expect(
      AMT_DEVIATION.evaluate(context({ transaction: txn({ amountPaise: 159_000n }) })),
    ).toBeNull();
  });

  it('falls back to the portfolio baseline and says so when history is thin', () => {
    const signal = AMT_DEVIATION.evaluate(
      context({ transaction: txn({ amountPaise: 1_500_000n }), customerBaseline: null }),
    );
    expect(signal?.baseline).toBe(200_000);
    expect(signal?.label).toContain('portfolio');
  });

  it('cannot fire against a distribution with no spread', () => {
    expect(
      AMT_DEVIATION.evaluate(
        context({
          transaction: txn({ amountPaise: 9_000_000n }),
          customerBaseline: baseline({ stdDev: 0 }),
        }),
      ),
    ).toBeNull();
  });

  it('saturates rather than growing without bound', () => {
    const signal = AMT_DEVIATION.evaluate(
      context({ transaction: txn({ amountPaise: 99_000_000n }) }),
    );
    expect(signal?.normalizedSeverity).toBe(1);
  });
});

describe('AMT_CLUSTER_SMALL', () => {
  const probes = (count: number, amountPaise: bigint) =>
    series(count, NOW, 20_000, { amountPaise });

  it('fires on eight near-identical small payments within the window', () => {
    const attempts = probes(8, 200n);
    const signal = AMT_CLUSTER_SMALL.evaluate(
      context({ transaction: attempts[7], deviceTransactions: attempts }),
    );
    expect(signal?.observedValue).toBe(8);
    expect(signal?.threshold).toBe(8);
  });

  it('does not fire one short of the threshold', () => {
    const attempts = probes(7, 200n);
    expect(
      AMT_CLUSTER_SMALL.evaluate(
        context({ transaction: attempts[6], deviceTransactions: attempts }),
      ),
    ).toBeNull();
  });

  it('ignores payments too large to be card probes', () => {
    const attempts = probes(12, 500_000n);
    expect(
      AMT_CLUSTER_SMALL.evaluate(
        context({ transaction: attempts[11], deviceTransactions: attempts }),
      ),
    ).toBeNull();
  });

  it('does not fire when the amounts are genuinely different', () => {
    const varied = series(12, NOW, 20_000).map((entry, index) => ({
      ...entry,
      amountPaise: BigInt(1_000 + index * 900),
    }));
    expect(
      AMT_CLUSTER_SMALL.evaluate(context({ transaction: varied[11], deviceTransactions: varied })),
    ).toBeNull();
  });

  it('looks across the device rather than one account', () => {
    // Card testing cycles instruments and accounts through a single device.
    const attempts = probes(10, 300n).map((entry, index) => ({
      ...entry,
      customerId: `cust_${index}`,
      paymentMethodId: `pm_${index}`,
    }));
    const signal = AMT_CLUSTER_SMALL.evaluate(
      context({ transaction: attempts[9], recentTransactions: [], deviceTransactions: attempts }),
    );
    expect(signal?.observedValue).toBe(10);
  });

  it('does not fire when the cluster is spread beyond the window', () => {
    const attempts = series(10, NOW, DAY, { amountPaise: 200n });
    expect(
      AMT_CLUSTER_SMALL.evaluate(
        context({ transaction: attempts[9], deviceTransactions: attempts }),
      ),
    ).toBeNull();
  });
});
