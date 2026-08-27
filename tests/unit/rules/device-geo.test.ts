import { describe, expect, it } from 'vitest';
import {
  DEV_NEW_HIGH_VALUE,
  DEV_SHARED_MULTI_CUST,
  NET_LINKED_CLUSTER,
} from '@/domain/risk-engine/rules/device';
import { GEO_IMPOSSIBLE_TRAVEL, GEO_MISMATCH } from '@/domain/risk-engine/rules/geo';
import { PM_NEW_METHOD_HIGH_VALUE } from '@/domain/risk-engine/rules/payment-method';
import { DAY, HOUR, MINUTE, NOW, context, series, txn } from './context';

const JAKARTA = { geoCity: 'Jakarta', geoCountry: 'ID', lat: -6.2088, lon: 106.8456 };
const DELHI = { geoCity: 'Delhi', lat: 28.6139, lon: 77.209 };

const withHistory = (count = 8) => series(count, new Date(NOW.getTime() - HOUR), DAY);

describe('DEV_NEW_HIGH_VALUE', () => {
  const freshDevice = {
    id: 'dev_new1',
    firstSeenAt: new Date(NOW.getTime() - 6 * HOUR),
    lastSeenAt: NOW,
  };

  it('fires for an established customer on a device first seen hours ago', () => {
    const history = withHistory();
    const signal = DEV_NEW_HIGH_VALUE.evaluate(
      context({
        transaction: txn({ amountPaise: 400_000n }),
        recentTransactions: history,
        device: freshDevice,
      }),
    );
    expect(signal?.threshold).toBe(150_000);
    expect(signal?.normalizedSeverity).toBeGreaterThanOrEqual(0.6);
  });

  it('does not fire once the device is older than the window', () => {
    const history = withHistory();
    expect(
      DEV_NEW_HIGH_VALUE.evaluate(
        context({
          transaction: txn({ amountPaise: 400_000n }),
          recentTransactions: history,
          device: {
            id: 'dev_x',
            firstSeenAt: new Date(NOW.getTime() - 25 * HOUR),
            lastSeenAt: NOW,
          },
        }),
      ),
    ).toBeNull();
  });

  it('does not fire below the amount percentile', () => {
    expect(
      DEV_NEW_HIGH_VALUE.evaluate(
        context({
          transaction: txn({ amountPaise: 149_999n }),
          recentTransactions: withHistory(),
          device: freshDevice,
        }),
      ),
    ).toBeNull();
  });

  it('does not fire for a customer with no established pattern', () => {
    // Everyone's first device is new; that is not a signal.
    expect(
      DEV_NEW_HIGH_VALUE.evaluate(
        context({
          transaction: txn({ amountPaise: 400_000n }),
          recentTransactions: series(2, NOW, DAY),
          device: freshDevice,
        }),
      ),
    ).toBeNull();
  });

  it('does not fire when the payment carried no device', () => {
    expect(
      DEV_NEW_HIGH_VALUE.evaluate(
        context({
          transaction: txn({ amountPaise: 400_000n, deviceId: null }),
          recentTransactions: withHistory(),
          device: null,
        }),
      ),
    ).toBeNull();
  });
});

describe('DEV_SHARED_MULTI_CUST', () => {
  const usage = (distinct: number) => ({
    deviceId: 'dev_7f31',
    firstSeenAt: new Date(NOW.getTime() - 10 * DAY),
    distinctCustomers7d: distinct,
    distinctCustomerIds: Array.from({ length: distinct }, (_, index) => `cust_${index}`),
  });

  it('fires at three accounts on one device', () => {
    const signal = DEV_SHARED_MULTI_CUST.evaluate(context({ deviceUsage: usage(3) }));
    expect(signal?.observedValue).toBe(3);
    expect(signal?.evidenceRefs).toContain('dev_7f31');
  });

  it('does not fire at two, which is an ordinary household', () => {
    expect(DEV_SHARED_MULTI_CUST.evaluate(context({ deviceUsage: usage(2) }))).toBeNull();
  });

  it('grows more severe as more accounts appear, then saturates', () => {
    const three = DEV_SHARED_MULTI_CUST.evaluate(context({ deviceUsage: usage(3) }));
    const four = DEV_SHARED_MULTI_CUST.evaluate(context({ deviceUsage: usage(4) }));
    const many = DEV_SHARED_MULTI_CUST.evaluate(context({ deviceUsage: usage(12) }));
    expect(four?.normalizedSeverity).toBeGreaterThan(three?.normalizedSeverity ?? 1);
    expect(many?.normalizedSeverity).toBe(1);
  });

  it('does not fire without device usage data', () => {
    expect(DEV_SHARED_MULTI_CUST.evaluate(context({ deviceUsage: null }))).toBeNull();
  });
});

describe('NET_LINKED_CLUSTER', () => {
  const cluster = (size: number, formationSpanHours: number) => ({
    memberIds: Array.from({ length: size }, (_, index) => `cust_${index}`),
    size,
    formationSpanHours,
    linkTypes: ['SHARED_DEVICE'],
  });

  it('fires for three or more accounts formed inside the window', () => {
    const signal = NET_LINKED_CLUSTER.evaluate(context({ cluster: cluster(4, 38) }));
    expect(signal?.observedValue).toBe(4);
    expect(signal?.groupKey).toBe('CLUSTER:cust_0');
    expect(signal?.label).toContain('38 hours');
  });

  it('does not fire for a pair', () => {
    expect(NET_LINKED_CLUSTER.evaluate(context({ cluster: cluster(2, 10) }))).toBeNull();
  });

  it('does not fire for accounts that accumulated slowly', () => {
    // Three friends who signed up over a year are not a ring.
    expect(NET_LINKED_CLUSTER.evaluate(context({ cluster: cluster(4, 8_000) }))).toBeNull();
  });

  it('does not fire when the account is in no cluster', () => {
    expect(NET_LINKED_CLUSTER.evaluate(context({ cluster: null }))).toBeNull();
  });
});

describe('GEO_MISMATCH', () => {
  it('fires on a city the customer has never used', () => {
    const history = series(6, new Date(NOW.getTime() - HOUR), DAY);
    const signal = GEO_MISMATCH.evaluate(
      context({
        transaction: txn({ ...DELHI }),
        recentTransactions: [...history, txn({ ...DELHI })],
      }),
    );
    expect(signal?.label).toContain('Delhi');
  });

  it('does not fire for a city already in the customer history', () => {
    const history = series(6, new Date(NOW.getTime() - HOUR), DAY, {
      geoCity: 'Delhi',
      lat: 28.6139,
      lon: 77.209,
    });
    expect(
      GEO_MISMATCH.evaluate(
        context({
          transaction: txn({ ...DELHI }),
          recentTransactions: [...history, txn({ ...DELHI })],
        }),
      ),
    ).toBeNull();
  });

  it('does not fire without enough history to establish a pattern', () => {
    const history = series(3, new Date(NOW.getTime() - HOUR), DAY);
    expect(
      GEO_MISMATCH.evaluate(
        context({
          transaction: txn({ ...DELHI }),
          recentTransactions: [...history, txn({ ...DELHI })],
        }),
      ),
    ).toBeNull();
  });

  it('treats the customer home city as known even without history there', () => {
    const history = series(6, new Date(NOW.getTime() - HOUR), DAY, {
      geoCity: 'Pune',
      lat: 18.52,
      lon: 73.85,
    });
    expect(
      GEO_MISMATCH.evaluate(
        context({ transaction: txn(), recentTransactions: [...history, txn()] }),
      ),
    ).toBeNull();
  });
});

describe('GEO_IMPOSSIBLE_TRAVEL', () => {
  const pair = (minutesApart: number, destination = JAKARTA) => {
    const first = txn({ createdAt: new Date(NOW.getTime() - minutesApart * MINUTE) });
    const second = txn({ ...destination, createdAt: NOW });
    return { first, second, recent: [first, second] };
  };

  it('fires when the implied speed exceeds what any aircraft achieves', () => {
    const { second, recent } = pair(45);
    const signal = GEO_IMPOSSIBLE_TRAVEL.evaluate(
      context({ transaction: second, recentTransactions: recent }),
    );
    expect(signal?.observedValue).toBeGreaterThan(900);
    expect(signal?.normalizedSeverity).toBe(1);
    expect(signal?.label).toContain('Jakarta');
  });

  it('does not fire when there is time to make the journey', () => {
    const { second, recent } = pair(60 * 24);
    expect(
      GEO_IMPOSSIBLE_TRAVEL.evaluate(context({ transaction: second, recentTransactions: recent })),
    ).toBeNull();
  });

  it('ignores short hops where positioning error dominates', () => {
    const near = txn({ geoCity: 'Thane', lat: 19.2183, lon: 72.9781, createdAt: NOW });
    const before = txn({ createdAt: new Date(NOW.getTime() - MINUTE) });
    expect(
      GEO_IMPOSSIBLE_TRAVEL.evaluate(
        context({ transaction: near, recentTransactions: [before, near] }),
      ),
    ).toBeNull();
  });

  it('does not fire on the first transaction a customer makes', () => {
    const only = txn({ ...JAKARTA });
    expect(
      GEO_IMPOSSIBLE_TRAVEL.evaluate(context({ transaction: only, recentTransactions: [only] })),
    ).toBeNull();
  });
});

describe('PM_NEW_METHOD_HIGH_VALUE', () => {
  it('fires on a first use carrying a high-value payment', () => {
    const signal = PM_NEW_METHOD_HIGH_VALUE.evaluate(
      context({
        transaction: txn({ amountPaise: 200_000n }),
        paymentMethod: {
          id: 'pm_new',
          type: 'CARD',
          fingerprint: 'cf_new',
          binCountry: 'IN',
          firstUsedAt: NOW,
        },
      }),
    );
    expect(signal?.threshold).toBe(130_000);
    expect(signal?.normalizedSeverity).toBeGreaterThanOrEqual(0.5);
  });

  it('does not fire for an instrument the customer has used before', () => {
    expect(
      PM_NEW_METHOD_HIGH_VALUE.evaluate(context({ transaction: txn({ amountPaise: 200_000n }) })),
    ).toBeNull();
  });

  it('does not fire below the amount percentile', () => {
    expect(
      PM_NEW_METHOD_HIGH_VALUE.evaluate(
        context({
          transaction: txn({ amountPaise: 129_999n }),
          paymentMethod: {
            id: 'pm_new',
            type: 'CARD',
            fingerprint: 'cf_new',
            binCountry: 'IN',
            firstUsedAt: NOW,
          },
        }),
      ),
    ).toBeNull();
  });
});
