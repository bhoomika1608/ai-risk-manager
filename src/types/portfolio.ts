import type { AlertSeverity, RiskBand } from '@/types';

export type OverviewWindow = '24h' | '7d' | '30d';

export interface PortfolioOverview {
  window: OverviewWindow;
  asOf: string;
  composite: {
    score: number;
    band: RiskBand;
    deltaPercent: number;
    components: Array<{ label: string; value: number }>;
  };
  metrics: {
    exposurePaise: string;
    suspiciousTransactions: number;
    highRiskCustomers: number;
    openCriticalAlerts: number;
    chargebackRiskRate: number;
    paymentAnomalyRate: number;
  };
  trend: Array<{ date: string; score: number }>;
  patterns: Array<{
    id: string;
    title: string;
    severity: AlertSeverity;
    entityCount: number;
    exposurePaise: string;
    firstSeen: string;
    entityType: string;
    entityId: string;
  }>;
  incidents: Array<{
    id: string;
    title: string;
    severity: AlertSeverity;
    exposurePaise: string;
    createdAt: string;
  }>;
}
