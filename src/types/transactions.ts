import type { AlertSeverity, RiskBand } from './index';

/**
 * DTOs for the transaction surfaces. These are the contract between the loaders and the
 * components; Prisma models never cross into the view layer (Rules.md §3).
 *
 * Money crosses as a decimal string of paise, because a bigint cannot be serialised into
 * a React Server Component payload. It is parsed back with BigInt() before formatting,
 * so no float ever touches currency.
 */

export const TRANSACTION_STATUSES = [
  'CREATED',
  'AUTHORIZED',
  'CAPTURED',
  'FAILED',
  'REFUNDED',
] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export const TRANSACTION_SORT_FIELDS = ['createdAt', 'amount', 'score'] as const;
export type TransactionSortField = (typeof TRANSACTION_SORT_FIELDS)[number];

export const SORT_DIRECTIONS = ['asc', 'desc'] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

export interface TransactionFilters {
  band?: RiskBand;
  status?: TransactionStatus;
  merchantCategory?: string;
  /** Matches a transaction, customer or device identifier. */
  query?: string;
  from?: Date;
  to?: Date;
  minScore?: number;
}

export interface TransactionListItem {
  id: string;
  createdAt: string;
  customerId: string;
  deviceId: string | null;
  amountPaise: string;
  status: TransactionStatus;
  geoCity: string;
  geoCountry: string;
  merchantCategory: string;
  paymentMethodType: string;
  score: number | null;
  band: RiskBand | null;
  signalCount: number;
}

export interface SignalDetail {
  id: string;
  ruleId: string;
  ruleName: string;
  ruleDescription: string;
  category: string;
  severity: AlertSeverity;
  normalizedSeverity: number;
  weight: number;
  /** weight × normalizedSeverity — this signal's share of the raw score. */
  contribution: number;
  observedValue: number;
  threshold: number;
  baseline: number | null;
  label: string;
  evidenceRefs: string[];
}

export interface TransactionDetail {
  id: string;
  createdAt: string;
  amountPaise: string;
  currency: string;
  status: TransactionStatus;
  attemptNumber: number;
  merchantCategory: string;
  geoCity: string;
  geoCountry: string;
  ipSubnet: string;
  customer: {
    id: string;
    emailMasked: string;
    city: string;
    country: string;
    segment: string;
    tenureDays: number;
    transactionCount: number;
    disputeCount: number;
  };
  device: { id: string; type: string; os: string; browser: string; firstSeenAt: string } | null;
  paymentMethod: {
    id: string;
    type: string;
    last4: string | null;
    binCountry: string | null;
    issuer: string | null;
  };
  risk: {
    score: number;
    band: RiskBand;
    confidence: number;
    ruleSetVersion: string;
    computedAt: string;
    /** Sum of every signal's contribution — the raw input to the published curve. */
    rawScore: number;
  } | null;
  signals: SignalDetail[];
  disputes: Array<{ id: string; reasonCode: string; status: string; openedAt: string }>;
}
