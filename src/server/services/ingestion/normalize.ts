import type { RawCustomer, RawDispute, RawTransaction } from './types';

/**
 * The only module that knows source-specific field names (Architecture.md §7).
 *
 * Conversions that matter: minor units become bigint paise, epoch seconds become Date,
 * and the source's status vocabulary becomes our closed union. Anything unrecognised
 * throws rather than being guessed at — a silently mis-mapped payment status would
 * corrupt every downstream risk calculation.
 */

export type TransactionStatus = 'CREATED' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'REFUNDED';
export type DisputeStatus = 'OPEN' | 'UNDER_REVIEW' | 'WON' | 'LOST';

export interface NormalizedCustomer {
  id: string;
  externalId: string;
  emailMasked: string;
  emailRoot: string;
  createdAt: Date;
  country: string;
  city: string;
  segment: string;
  tenureDays: number;
}

export interface NormalizedTransaction {
  id: string;
  customerId: string;
  deviceId: string | null;
  paymentMethodId: string;
  amountPaise: bigint;
  currency: string;
  status: TransactionStatus;
  createdAt: Date;
  ipHash: string;
  ipSubnet: string;
  geoCountry: string;
  geoCity: string;
  lat: number;
  lon: number;
  attemptNumber: number;
  merchantCategory: string;
}

export interface NormalizedDispute {
  id: string;
  transactionId: string;
  reasonCode: string;
  amountPaise: bigint;
  status: DisputeStatus;
  openedAt: Date;
}

const TRANSACTION_STATUS: Record<RawTransaction['status'], TransactionStatus> = {
  created: 'CREATED',
  authorized: 'AUTHORIZED',
  captured: 'CAPTURED',
  failed: 'FAILED',
  refunded: 'REFUNDED',
};

const DISPUTE_STATUS: Record<RawDispute['status'], DisputeStatus> = {
  open: 'OPEN',
  under_review: 'UNDER_REVIEW',
  won: 'WON',
  lost: 'LOST',
};

function epochSecondsToDate(seconds: number, field: string): Date {
  if (!Number.isFinite(seconds)) {
    throw new Error(`Ingestion: ${field} is not a finite epoch timestamp`);
  }
  return new Date(seconds * 1_000);
}

function minorUnitsToPaise(amount: number, field: string): bigint {
  if (!Number.isInteger(amount)) {
    throw new Error(`Ingestion: ${field} must be an integer in minor units, received ${amount}`);
  }
  return BigInt(amount);
}

export function normalizeCustomer(raw: RawCustomer): NormalizedCustomer {
  return {
    id: raw.id,
    externalId: raw.external_id,
    emailMasked: raw.email_masked,
    emailRoot: raw.email_root,
    createdAt: epochSecondsToDate(raw.created_at, 'customer.created_at'),
    country: raw.country,
    city: raw.city,
    segment: raw.segment,
    tenureDays: raw.tenure_days,
  };
}

export function normalizeTransaction(raw: RawTransaction): NormalizedTransaction {
  const status = TRANSACTION_STATUS[raw.status];
  if (!status) {
    throw new Error(`Ingestion: unrecognised payment status "${raw.status}" on ${raw.id}`);
  }

  return {
    id: raw.id,
    customerId: raw.customer_id,
    deviceId: raw.device_id,
    paymentMethodId: raw.payment_method_id,
    amountPaise: minorUnitsToPaise(raw.amount, `payment.amount on ${raw.id}`),
    currency: raw.currency,
    status,
    createdAt: epochSecondsToDate(raw.created_at, `payment.created_at on ${raw.id}`),
    ipHash: raw.meta.ip_hash,
    ipSubnet: raw.meta.ip_subnet,
    geoCountry: raw.meta.geo_country,
    geoCity: raw.meta.geo_city,
    lat: raw.meta.lat,
    lon: raw.meta.lon,
    attemptNumber: raw.attempt,
    merchantCategory: raw.notes.merchant_category,
  };
}

export function normalizeDispute(raw: RawDispute): NormalizedDispute {
  const status = DISPUTE_STATUS[raw.status];
  if (!status) {
    throw new Error(`Ingestion: unrecognised dispute status "${raw.status}" on ${raw.id}`);
  }

  return {
    id: raw.id,
    transactionId: raw.payment_id,
    reasonCode: raw.reason_code,
    amountPaise: minorUnitsToPaise(raw.amount, `dispute.amount on ${raw.id}`),
    status,
    openedAt: epochSecondsToDate(raw.opened_at, `dispute.opened_at on ${raw.id}`),
  };
}
