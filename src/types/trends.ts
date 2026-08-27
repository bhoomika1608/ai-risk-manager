import type { RiskBand } from '@/types';

/**
 * DTOs for the trends and anomaly surfaces (PRD §6.10).
 *
 * Every series here is aggregated on the server — from `PortfolioMetric`, `Anomaly` and
 * the derived `RiskScore` table. No chart receives raw transactions to add up, because a
 * figure a client computes is a figure nobody can reconcile against the database.
 */

export interface TrendPoint {
  date: string;
  compositeScore: number;
  band: RiskBand;
  exposurePaise: string;
  transactions: number;
  disputes: number;
  failures: number;
  anomalies: number;
}

export interface AnomalyTypeCount {
  type: string;
  total: number;
  /** Broken out so a bar can say how much of its length is the serious part. */
  critical: number;
  highRisk: number;
  suspicious: number;
}

export interface BandCount {
  band: RiskBand;
  customers: number;
}

export interface GeoConcentrationRow {
  city: string;
  transactions: number;
  highRisk: number;
  /** High-risk payments as a share of the city's own volume, 0–1. */
  highRiskShare: number;
}

export interface TrendsView {
  windowDays: number;
  series: TrendPoint[];
  anomaliesByType: AnomalyTypeCount[];
  distribution: BandCount[];
  geography: GeoConcentrationRow[];
}

export interface AnomalyFeedItem {
  id: string;
  type: string;
  classification: 'NORMAL' | 'SUSPICIOUS' | 'HIGH_RISK' | 'CRITICAL';
  windowStart: string;
  windowEnd: string;
  observedValue: number;
  baseline: number;
  deviation: number;
  scope: string | null;
  entityType: string | null;
  entityId: string | null;
  evidenceRefs: string[];
  createdAt: string;
}
