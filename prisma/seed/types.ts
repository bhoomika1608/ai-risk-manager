import type { Rng, IdFactory } from './rng.ts';

/**
 * In-memory shapes the generators build before anything is written. They mirror the
 * Prisma create inputs but stay plain objects so generators need no database access.
 */

export type PaymentMethodType = 'CARD' | 'UPI' | 'NETBANKING' | 'WALLET';
export type TransactionStatus = 'CREATED' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'REFUNDED';
export type DisputeStatus = 'OPEN' | 'UNDER_REVIEW' | 'WON' | 'LOST';

export type Role = 'VIEWER' | 'ANALYST' | 'MANAGER';

export interface SeedUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  passwordHash: string;
}

export interface SeedCustomer {
  id: string;
  externalId: string;
  emailMasked: string;
  emailRoot: string;
  country: string;
  city: string;
  segment: string;
  tenureDays: number;
  createdAt: Date;
}

export interface SeedDevice {
  id: string;
  fingerprint: string;
  type: string;
  os: string;
  browser: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
}

export interface SeedPaymentMethod {
  id: string;
  customerId: string;
  type: PaymentMethodType;
  fingerprint: string;
  last4: string | null;
  binCountry: string | null;
  issuer: string | null;
  createdAt: Date;
}

export interface SeedTransaction {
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

export interface SeedDispute {
  id: string;
  transactionId: string;
  reasonCode: string;
  amountPaise: bigint;
  status: DisputeStatus;
  openedAt: Date;
}

export interface SeedRefund {
  id: string;
  transactionId: string;
  amountPaise: bigint;
  reason: string;
  createdAt: Date;
}

export interface SeedWorld {
  customers: SeedCustomer[];
  devices: SeedDevice[];
  paymentMethods: SeedPaymentMethod[];
  transactions: SeedTransaction[];
  disputes: SeedDispute[];
  refunds: SeedRefund[];
}

/** Shared context every generator and scenario receives. */
export interface SeedContext {
  rng: Rng;
  ids: IdFactory;
  /** End of the generated window. All timestamps are computed backwards from here. */
  anchor: Date;
  /** Customer id -> the devices that customer normally transacts from. */
  devicesByCustomer: Map<string, string[]>;
  /** Customer id -> that customer's payment methods. */
  methodsByCustomer: Map<string, SeedPaymentMethod[]>;
}

/**
 * What a scenario reports about itself. Written to a seed-only manifest for tests;
 * never persisted to the database and never read by application code.
 */
export interface ScenarioManifestEntry {
  key: string;
  name: string;
  expectation: string;
  customerIds: string[];
  deviceIds: string[];
  transactionIds: string[];
  disputeIds: string[];
}

export interface Scenario {
  key: string;
  name: string;
  /** What the risk engine is expected to find. Read by the Phase 2 acceptance tests. */
  expectation: string;
  plant(world: SeedWorld, context: SeedContext): ScenarioManifestEntry;
}
