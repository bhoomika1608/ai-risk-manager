import type { Page } from '@/types';

/**
 * The seam between this product and whatever system supplies payment data
 * (Architecture.md §7).
 *
 * Raw shapes deliberately mirror how a payment gateway actually returns records —
 * snake_case keys, integer minor units, epoch seconds, lower-case status vocabulary —
 * rather than the shape our domain wants. Everything downstream of `normalize.ts`
 * sees only normalised records, so swapping the source touches this folder and nothing
 * else.
 */

export interface RawCustomer {
  id: string;
  entity: 'customer';
  external_id: string;
  email_masked: string;
  email_root: string;
  created_at: number;
  country: string;
  city: string;
  segment: string;
  tenure_days: number;
}

export interface RawTransaction {
  id: string;
  entity: 'payment';
  /** Minor units (paise). Integer, never a decimal. */
  amount: number;
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'failed' | 'refunded';
  created_at: number;
  customer_id: string;
  payment_method_id: string;
  device_id: string | null;
  attempt: number;
  notes: {
    merchant_category: string;
  };
  meta: {
    ip_hash: string;
    ip_subnet: string;
    geo_country: string;
    geo_city: string;
    lat: number;
    lon: number;
  };
}

export interface RawDispute {
  id: string;
  entity: 'dispute';
  payment_id: string;
  reason_code: string;
  amount: number;
  status: 'open' | 'under_review' | 'won' | 'lost';
  opened_at: number;
}

export interface PaymentDataSource {
  readonly name: string;
  fetchTransactions(since: Date, cursor?: string): Promise<Page<RawTransaction>>;
  fetchCustomers(ids: string[]): Promise<RawCustomer[]>;
  fetchDisputes(since: Date): Promise<RawDispute[]>;
}

/** Pagination limits apply to every source (Rules.md §5). */
export const INGESTION_PAGE_SIZE = 500;
export const INGESTION_MAX_PAGE_SIZE = 2_000;
