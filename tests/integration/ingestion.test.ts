import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { SyntheticDataSource } from '@/server/services/ingestion/synthetic';
import {
  normalizeCustomer,
  normalizeDispute,
  normalizeTransaction,
} from '@/server/services/ingestion/normalize';
import { INGESTION_PAGE_SIZE } from '@/server/services/ingestion/types';

/**
 * The ingestion seam (Architecture.md §7): a source emits gateway-shaped records and the
 * normaliser is the only thing that understands them. If this round-trip holds, swapping
 * in a Razorpay adapter is confined to this folder.
 */

const db = new PrismaClient();
const source = new SyntheticDataSource();
afterAll(async () => db.$disconnect());

const EPOCH = new Date(0);

describe('SyntheticDataSource', () => {
  it('paginates within the documented page size', async () => {
    const page = await source.fetchTransactions(EPOCH);

    expect(page.items.length).toBe(INGESTION_PAGE_SIZE);
    expect(page.limit).toBe(INGESTION_PAGE_SIZE);
    expect(page.offset).toBe(0);
    expect(page.total).toBeGreaterThan(INGESTION_PAGE_SIZE);
  });

  it('advances through pages without repeating or skipping rows', async () => {
    const first = await source.fetchTransactions(EPOCH);
    const second = await source.fetchTransactions(EPOCH, String(INGESTION_PAGE_SIZE));

    const firstIds = new Set(first.items.map((item) => item.id));
    const overlap = second.items.filter((item) => firstIds.has(item.id));
    expect(overlap).toEqual([]);
    expect(second.offset).toBe(INGESTION_PAGE_SIZE);
  });

  it('rejects a malformed cursor rather than silently restarting', async () => {
    await expect(source.fetchTransactions(EPOCH, 'not-a-number')).rejects.toThrow(/cursor/);
  });

  it('emits gateway-shaped records, not domain records', async () => {
    const page = await source.fetchTransactions(EPOCH);
    const item = page.items[0];
    if (!item) throw new Error('no transactions available');

    expect(item.entity).toBe('payment');
    expect(typeof item.amount).toBe('number');
    expect(Number.isInteger(item.amount)).toBe(true);
    expect(typeof item.created_at).toBe('number');
    expect(item.status).toBe(item.status.toLowerCase());
    expect(item.notes.merchant_category).toBeTruthy();
  });
});

describe('normalisation round-trip', () => {
  it('reconstructs the stored transaction exactly', async () => {
    const page = await source.fetchTransactions(EPOCH);
    const raw = page.items[0];
    if (!raw) throw new Error('no transactions available');

    const normalized = normalizeTransaction(raw);
    const stored = await db.transaction.findUniqueOrThrow({ where: { id: raw.id } });

    expect(normalized.amountPaise).toBe(stored.amountPaise);
    expect(typeof normalized.amountPaise).toBe('bigint');
    expect(normalized.status).toBe(stored.status);
    expect(normalized.createdAt.getTime()).toBe(
      Math.floor(stored.createdAt.getTime() / 1_000) * 1_000,
    );
    expect(normalized.customerId).toBe(stored.customerId);
    expect(normalized.deviceId).toBe(stored.deviceId);
    expect(normalized.merchantCategory).toBe(stored.merchantCategory);
    expect(normalized.ipSubnet).toBe(stored.ipSubnet);
  });

  it('reconstructs customers and disputes', async () => {
    const stored = await db.customer.findFirstOrThrow();
    const [rawCustomer] = await source.fetchCustomers([stored.id]);
    if (!rawCustomer) throw new Error('customer not returned by source');

    const customer = normalizeCustomer(rawCustomer);
    expect(customer.id).toBe(stored.id);
    expect(customer.emailRoot).toBe(stored.emailRoot);
    expect(customer.tenureDays).toBe(stored.tenureDays);

    const disputes = await source.fetchDisputes(EPOCH);
    const rawDispute = disputes[0];
    if (!rawDispute) throw new Error('no disputes available');

    const dispute = normalizeDispute(rawDispute);
    const storedDispute = await db.dispute.findUniqueOrThrow({ where: { id: rawDispute.id } });
    expect(dispute.transactionId).toBe(storedDispute.transactionId);
    expect(dispute.amountPaise).toBe(storedDispute.amountPaise);
    expect(dispute.status).toBe(storedDispute.status);
  });

  it('refuses an unrecognised status instead of guessing', () => {
    const page = {
      id: 'txn_000000',
      entity: 'payment',
      amount: 1000,
      currency: 'INR',
      created_at: 1,
      customer_id: 'cust_000000',
      payment_method_id: 'pm_000000',
      device_id: null,
      attempt: 1,
      notes: { merchant_category: 'fashion' },
      meta: {
        ip_hash: 'x',
        ip_subnet: '1.1.1.0/24',
        geo_country: 'IN',
        geo_city: 'Pune',
        lat: 0,
        lon: 0,
      },
    };

    expect(() =>
      // A source that invents a status must fail loudly; a mis-mapped payment state
      // would corrupt every downstream risk calculation.
      normalizeTransaction({ ...page, status: 'settled' } as never),
    ).toThrow(/unrecognised payment status/);
  });

  it('refuses a non-integer minor-unit amount', () => {
    const raw = {
      id: 'txn_000001',
      entity: 'payment' as const,
      amount: 1000.5,
      currency: 'INR',
      status: 'captured' as const,
      created_at: 1,
      customer_id: 'cust_000000',
      payment_method_id: 'pm_000000',
      device_id: null,
      attempt: 1,
      notes: { merchant_category: 'fashion' },
      meta: {
        ip_hash: 'x',
        ip_subnet: '1.1.1.0/24',
        geo_country: 'IN',
        geo_city: 'Pune',
        lat: 0,
        lon: 0,
      },
    };

    expect(() => normalizeTransaction(raw)).toThrow(/minor units/);
  });
});
