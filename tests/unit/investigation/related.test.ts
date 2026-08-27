import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RELATION_PARAMS,
  explainRelation,
  rankRelated,
  relationReasons,
  relationStrength,
  withinAmountBand,
  type RelatableTransaction,
} from '@/domain/investigation/related';

const BASE = new Date('2026-08-20T12:00:00.000Z');
const MINUTE = 60_000;
const HOUR = 3_600_000;

function txn(over: Partial<RelatableTransaction> = {}): RelatableTransaction {
  return {
    id: 'txn_000001',
    customerId: 'cust_a',
    deviceId: 'dev_1',
    amountPaise: 100_000n,
    geoCity: 'Mumbai',
    createdAt: BASE,
    ...over,
  };
}

describe('relationReasons', () => {
  it('never relates a transaction to itself', () => {
    const subject = txn();
    expect(relationReasons(subject, subject)).toEqual([]);
  });

  it('finds a shared device', () => {
    const reasons = relationReasons(
      txn(),
      txn({
        id: 'txn_2',
        customerId: 'cust_b',
        geoCity: 'Delhi',
        amountPaise: 900_000n,
        createdAt: new Date(BASE.getTime() + 5 * 24 * HOUR),
      }),
    );
    expect(reasons).toEqual(['DEVICE']);
  });

  it('does not relate on a device when the subject carried none', () => {
    const subject = txn({ deviceId: null });
    const reasons = relationReasons(
      subject,
      txn({
        id: 'txn_2',
        deviceId: null,
        customerId: 'cust_b',
        geoCity: 'Delhi',
        amountPaise: 9n,
        createdAt: new Date(BASE.getTime() + 40 * HOUR),
      }),
    );
    // Two payments both lacking a fingerprint have nothing in common.
    expect(reasons).toEqual([]);
  });

  it('orders reasons strongest first', () => {
    const reasons = relationReasons(txn(), txn({ id: 'txn_2' }));
    expect(reasons[0]).toBe('DEVICE');
    expect(reasons).toContain('CUSTOMER');
    expect(reasons).toContain('GEO');
    expect(reasons).toContain('TIMING');
  });

  it('treats amounts inside the tolerance as the same band', () => {
    const near = relationReasons(
      txn(),
      txn({
        id: 'txn_2',
        deviceId: 'dev_9',
        customerId: 'cust_b',
        geoCity: 'Delhi',
        amountPaise: 110_000n,
        createdAt: new Date(BASE.getTime() + 40 * HOUR),
      }),
    );
    expect(near).toEqual(['AMOUNT_BAND']);

    const far = relationReasons(
      txn(),
      txn({
        id: 'txn_3',
        deviceId: 'dev_9',
        customerId: 'cust_b',
        geoCity: 'Delhi',
        amountPaise: 400_000n,
        createdAt: new Date(BASE.getTime() + 40 * HOUR),
      }),
    );
    expect(far).toEqual([]);
  });

  it('relates payments within the timing window and not outside it', () => {
    const inside = relationReasons(
      txn(),
      txn({
        id: 'txn_2',
        deviceId: 'dev_9',
        customerId: 'cust_b',
        geoCity: 'Delhi',
        amountPaise: 999_999n,
        createdAt: new Date(BASE.getTime() + 30 * MINUTE),
      }),
    );
    expect(inside).toEqual(['TIMING']);

    const outside = relationReasons(
      txn(),
      txn({
        id: 'txn_3',
        deviceId: 'dev_9',
        customerId: 'cust_b',
        geoCity: 'Delhi',
        amountPaise: 999_999n,
        createdAt: new Date(BASE.getTime() + 12 * HOUR),
      }),
    );
    expect(outside).toEqual([]);
  });

  it('is symmetric in time, before or after the subject', () => {
    const before = relationReasons(
      txn(),
      txn({
        id: 'txn_2',
        deviceId: null,
        customerId: 'cust_b',
        geoCity: 'Delhi',
        amountPaise: 999_999n,
        createdAt: new Date(BASE.getTime() - 30 * MINUTE),
      }),
    );
    expect(before).toEqual(['TIMING']);
  });
});

describe('withinAmountBand', () => {
  it('scales with the subject rather than using a fixed rupee window', () => {
    // 15% of ₹100 is ₹15; 15% of ₹1,00,000 is ₹15,000.
    expect(withinAmountBand(10_000n, 11_400n, 0.15)).toBe(true);
    expect(withinAmountBand(10_000_000n, 11_400_000n, 0.15)).toBe(true);
    expect(withinAmountBand(10_000n, 12_000n, 0.15)).toBe(false);
  });

  it('handles a zero subject without dividing by it', () => {
    expect(withinAmountBand(0n, 0n, 0.15)).toBe(true);
    expect(withinAmountBand(0n, 1n, 0.15)).toBe(false);
  });

  it('is symmetric above and below', () => {
    expect(withinAmountBand(100_000n, 90_000n, 0.15)).toBe(true);
    expect(withinAmountBand(100_000n, 110_000n, 0.15)).toBe(true);
  });
});

describe('relationStrength and explainRelation', () => {
  it('ranks a shared device above a shared hour', () => {
    expect(relationStrength(['DEVICE'])).toBeGreaterThan(relationStrength(['TIMING']));
  });

  it('names every reason in plain English', () => {
    const subject = txn();
    expect(explainRelation(subject, ['DEVICE'])).toBe('Shares same device dev_1.');
    expect(explainRelation(subject, ['DEVICE', 'GEO'])).toBe(
      'Shares same device dev_1 and same location Mumbai.',
    );
    expect(explainRelation(subject, [])).toBe('No shared attributes.');
  });

  it('never returns an unexplained relation', () => {
    const subject = txn();
    const ranked = rankRelated(subject, [txn({ id: 'txn_2' })]);
    for (const entry of ranked) {
      expect(entry.reasons.length).toBeGreaterThan(0);
      expect(entry.explanation).not.toBe('No shared attributes.');
      expect(entry.explanation.length).toBeGreaterThan(10);
    }
  });
});

describe('rankRelated', () => {
  it('excludes unrelated candidates entirely', () => {
    const unrelated = txn({
      id: 'txn_9',
      customerId: 'cust_z',
      deviceId: 'dev_z',
      geoCity: 'Kolkata',
      amountPaise: 9_000_000n,
      createdAt: new Date(BASE.getTime() + 20 * 24 * HOUR),
    });
    expect(rankRelated(txn(), [unrelated])).toEqual([]);
  });

  it('puts the strongest relationship first', () => {
    const weak = txn({
      id: 'txn_weak',
      customerId: 'cust_b',
      deviceId: 'dev_9',
      geoCity: 'Delhi',
      amountPaise: 5n,
      createdAt: new Date(BASE.getTime() + MINUTE),
    });
    const strong = txn({
      id: 'txn_strong',
      customerId: 'cust_b',
      geoCity: 'Delhi',
      amountPaise: 5n,
      createdAt: new Date(BASE.getTime() + 5 * 24 * HOUR),
    });

    const ranked = rankRelated(txn(), [weak, strong]);
    expect(ranked[0]?.transaction.id).toBe('txn_strong');
    expect(ranked[0]?.reasons).toContain('DEVICE');
  });

  it('breaks ties deterministically so the same evidence always reads the same way', () => {
    const a = txn({ id: 'txn_aaa', customerId: 'cust_b' });
    const b = txn({ id: 'txn_bbb', customerId: 'cust_b' });
    const first = rankRelated(txn(), [a, b]).map((entry) => entry.transaction.id);
    const second = rankRelated(txn(), [b, a]).map((entry) => entry.transaction.id);
    expect(first).toEqual(second);
  });

  it('honours a tuned tolerance', () => {
    const candidate = txn({
      id: 'txn_2',
      customerId: 'cust_b',
      deviceId: 'dev_9',
      geoCity: 'Delhi',
      amountPaise: 200_000n,
      createdAt: new Date(BASE.getTime() + 40 * HOUR),
    });
    expect(rankRelated(txn(), [candidate])).toEqual([]);
    expect(
      rankRelated(txn(), [candidate], { ...DEFAULT_RELATION_PARAMS, amountTolerance: 1.5 }),
    ).toHaveLength(1);
  });
});
