import type { AlertSeverity } from '@/types';

export const ALERT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'DISMISSED', 'ESCALATED'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

export interface AlertListItem {
  id: string;
  title: string;
  severity: AlertSeverity;
  status: AlertStatus;
  exposurePaise: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  assignee: { id: string; name: string } | null;
  fires: number;
  signalIds: string[];
  transactionIds: string[];
  relatedEntityIds: string[];
  contributingFindings: string[];
}

export interface AlertDetail extends AlertListItem {
  signals: Array<{
    id: string;
    ruleId: string;
    label: string;
    observedValue: number;
    threshold: number;
    baseline: number | null;
    evidenceRefs: string[];
    transactionId: string;
  }>;
}
