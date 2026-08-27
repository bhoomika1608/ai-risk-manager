import type { RiskBand } from './index';
import type { TransactionStatus } from './transactions';

/** DTOs for the customer surfaces (PRD §6.4). */

export interface CustomerListItem {
  id: string;
  emailMasked: string;
  city: string;
  country: string;
  segment: string;
  tenureDays: number;
  transactionCount: number;
  score: number | null;
  band: RiskBand | null;
}

export interface SpendBucket {
  label: string;
  count: number;
  /** Share of the customer's payments in this band, 0–1. */
  share: number;
}

export interface CustomerProfile {
  id: string;
  emailMasked: string;
  city: string;
  country: string;
  segment: string;
  tenureDays: number;
  createdAt: string;
  risk: { score: number; band: RiskBand; confidence: number; computedAt: string } | null;
  lifetime: {
    transactionCount: number;
    totalPaise: string;
    failedCount: number;
    disputeCount: number;
    refundCount: number;
    firstSeen: string | null;
    lastSeen: string | null;
  };
  last30Days: {
    transactionCount: number;
    totalPaise: string;
    failedCount: number;
    averagePaise: string;
  };
  spendDistribution: SpendBucket[];
  /** Locations the customer has paid from, most frequent first. */
  knownGeos: Array<{ city: string; country: string; count: number }>;
  knownDevices: Array<{
    id: string;
    type: string;
    os: string;
    firstSeenAt: string;
    count: number;
    /** Distinct customers seen on this device — a shared device is the signal. */
    sharedWith: number;
  }>;
  /** Daily risk posture over the trailing 30 days, from stored transaction scores. */
  scoreTrend: Array<{ day: string; score: number; transactions: number }>;
  linkedCustomers: Array<{
    id: string;
    linkType: string | null;
    viaId: string | null;
    depth: number;
  }>;
  recentTransactions: Array<{
    id: string;
    createdAt: string;
    amountPaise: string;
    status: TransactionStatus;
    geoCity: string;
    merchantCategory: string;
    score: number | null;
    band: RiskBand | null;
  }>;
  openAlerts: Array<{ id: string; title: string; severity: string; status: string }>;
}
