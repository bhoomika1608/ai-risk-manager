import 'server-only';
import type { DisputeStatus, TransactionStatus } from '@prisma/client';
import { db } from '@/lib/db';
import type { Page } from '@/types';
import {
  INGESTION_MAX_PAGE_SIZE,
  INGESTION_PAGE_SIZE,
  type PaymentDataSource,
  type RawCustomer,
  type RawDispute,
  type RawTransaction,
} from './types';

/**
 * The synthetic source backing the hackathon build.
 *
 * It reads the seeded dataset and re-emits it in gateway shape, so the normaliser is
 * exercised on the same path a real adapter would use. Replacing this class with a
 * RazorpayDataSource is the whole migration — no consumer of the interface changes.
 */
export class SyntheticDataSource implements PaymentDataSource {
  readonly name = 'synthetic';

  async fetchTransactions(since: Date, cursor?: string): Promise<Page<RawTransaction>> {
    const offset = parseCursor(cursor);
    const limit = INGESTION_PAGE_SIZE;

    const [rows, total] = await Promise.all([
      db.transaction.findMany({
        where: { createdAt: { gte: since } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: offset,
        take: limit,
        select: {
          id: true,
          amountPaise: true,
          currency: true,
          status: true,
          createdAt: true,
          customerId: true,
          paymentMethodId: true,
          deviceId: true,
          attemptNumber: true,
          merchantCategory: true,
          ipHash: true,
          ipSubnet: true,
          geoCountry: true,
          geoCity: true,
          lat: true,
          lon: true,
        },
      }),
      db.transaction.count({ where: { createdAt: { gte: since } } }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        entity: 'payment',
        amount: Number(row.amountPaise),
        currency: row.currency,
        status: TO_RAW_PAYMENT_STATUS[row.status],
        created_at: Math.floor(row.createdAt.getTime() / 1_000),
        customer_id: row.customerId,
        payment_method_id: row.paymentMethodId,
        device_id: row.deviceId,
        attempt: row.attemptNumber,
        notes: { merchant_category: row.merchantCategory },
        meta: {
          ip_hash: row.ipHash,
          ip_subnet: row.ipSubnet,
          geo_country: row.geoCountry,
          geo_city: row.geoCity,
          lat: row.lat,
          lon: row.lon,
        },
      })),
      total,
      offset,
      limit,
    };
  }

  async fetchCustomers(ids: string[]): Promise<RawCustomer[]> {
    if (ids.length === 0) return [];
    const rows = await db.customer.findMany({
      where: { id: { in: ids.slice(0, INGESTION_MAX_PAGE_SIZE) } },
      select: {
        id: true,
        externalId: true,
        emailMasked: true,
        emailRoot: true,
        createdAt: true,
        country: true,
        city: true,
        segment: true,
        tenureDays: true,
      },
    });

    return rows.map((row) => ({
      id: row.id,
      entity: 'customer',
      external_id: row.externalId,
      email_masked: row.emailMasked,
      email_root: row.emailRoot,
      created_at: Math.floor(row.createdAt.getTime() / 1_000),
      country: row.country,
      city: row.city,
      segment: row.segment,
      tenure_days: row.tenureDays,
    }));
  }

  async fetchDisputes(since: Date): Promise<RawDispute[]> {
    const rows = await db.dispute.findMany({
      where: { openedAt: { gte: since } },
      orderBy: [{ openedAt: 'asc' }, { id: 'asc' }],
      take: INGESTION_MAX_PAGE_SIZE,
      select: {
        id: true,
        transactionId: true,
        reasonCode: true,
        amountPaise: true,
        status: true,
        openedAt: true,
      },
    });

    return rows.map((row) => ({
      id: row.id,
      entity: 'dispute',
      payment_id: row.transactionId,
      reason_code: row.reasonCode,
      amount: Number(row.amountPaise),
      status: TO_RAW_DISPUTE_STATUS[row.status],
      opened_at: Math.floor(row.openedAt.getTime() / 1_000),
    }));
  }
}

/**
 * Our stored vocabulary translated back into the gateway's. Written out rather than
 * lower-cased with a cast so an added enum member fails the build instead of silently
 * emitting an unmapped status.
 */
const TO_RAW_PAYMENT_STATUS: Record<TransactionStatus, RawTransaction['status']> = {
  CREATED: 'created',
  AUTHORIZED: 'authorized',
  CAPTURED: 'captured',
  FAILED: 'failed',
  REFUNDED: 'refunded',
};

const TO_RAW_DISPUTE_STATUS: Record<DisputeStatus, RawDispute['status']> = {
  OPEN: 'open',
  UNDER_REVIEW: 'under_review',
  WON: 'won',
  LOST: 'lost',
};

/** Cursors are opaque to callers; here they encode a row offset. */
function parseCursor(cursor?: string): number {
  if (!cursor) return 0;
  const offset = Number.parseInt(cursor, 10);
  if (!Number.isInteger(offset) || offset < 0) {
    throw new Error('Ingestion: malformed pagination cursor');
  }
  return offset;
}
