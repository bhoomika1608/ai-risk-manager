import type { RiskBand } from './index';
import type { SignalDetail, TransactionStatus } from './transactions';

/**
 * DTOs for the investigation workspace (PRD §6.5). The contract between the loaders and
 * the components; Prisma models never cross into the view layer (Rules.md §3).
 */

export const SUBJECT_TYPES = ['TRANSACTION', 'CUSTOMER', 'DEVICE'] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];

export function isSubjectType(value: string): value is SubjectType {
  for (const subject of SUBJECT_TYPES) {
    if (subject === value) return true;
  }
  return false;
}

// The workflow itself lives in the domain layer; re-exported here so a component has one
// import for everything it renders.
import type { InvestigationResolution, InvestigationStatus } from '@/domain/investigation/workflow';

export { INVESTIGATION_STATUSES, INVESTIGATION_RESOLUTIONS } from '@/domain/investigation/workflow';
export type { InvestigationStatus, InvestigationResolution };

/** Kinds of thing that can appear on the subject's timeline. */
export const TIMELINE_KINDS = [
  'TRANSACTION',
  'FAILED_PAYMENT',
  'DEVICE_FIRST_SEEN',
  'DISPUTE',
  'REFUND',
  'ALERT',
  'ANOMALY',
] as const;
export type TimelineKind = (typeof TIMELINE_KINDS)[number];

export interface TimelineEvent {
  id: string;
  kind: TimelineKind;
  at: string;
  title: string;
  detail: string;
  /** Set when the event is a payment, so the row can link to it. */
  transactionId: string | null;
  amountPaise: string | null;
  score: number | null;
  band: RiskBand | null;
  /** True when the risk engine flagged this moment, so the row is marked. */
  flagged: boolean;
}

/** Why one transaction is considered related to the subject. */
export const RELATION_REASONS = ['DEVICE', 'GEO', 'AMOUNT_BAND', 'TIMING', 'CUSTOMER'] as const;
export type RelationReason = (typeof RELATION_REASONS)[number];

export interface RelatedTransaction {
  id: string;
  createdAt: string;
  customerId: string;
  deviceId: string | null;
  amountPaise: string;
  status: TransactionStatus;
  geoCity: string;
  score: number | null;
  band: RiskBand | null;
  reasons: RelationReason[];
  /** Plain-English explanation of the link, rendered verbatim. */
  explanation: string;
}

export interface GraphNode {
  id: string;
  depth: number;
  linkType: string | null;
  strength: number | null;
  viaId: string | null;
  /** Set when the node is the subject's own customer. */
  isSubject: boolean;
}

export interface InvestigationNote {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface InvestigationRecord {
  id: string;
  status: InvestigationStatus;
  resolution: InvestigationResolution | null;
  openedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvestigationSubject {
  type: SubjectType;
  id: string;
  title: string;
  subtitle: string;
  score: number | null;
  band: RiskBand | null;
  confidence: number | null;
  /** Identifiers of the entities this subject resolves to, for cross-linking. */
  customerId: string | null;
  deviceId: string | null;
  transactionId: string | null;
}

export interface EvidenceRecord {
  reference: string;
  kind: 'TRANSACTION' | 'CUSTOMER' | 'DEVICE' | 'PAYMENT_METHOD' | 'DISPUTE' | 'UNKNOWN';
  /** Whether the reference resolves to a row that still exists. */
  resolved: boolean;
  summary: string;
  citedBy: string[];
}

/**
 * Result of an investigation mutation. Lives here rather than beside the actions: a
 * `'use server'` module may export only async functions, so a constant next to them
 * fails at build time.
 */
export interface ActionState {
  error: string | null;
  ok: boolean;
}

export const IDLE_ACTION_STATE: ActionState = { error: null, ok: false };

export interface InvestigationWorkspace {
  subject: InvestigationSubject;
  signals: SignalDetail[];
  timeline: TimelineEvent[];
  related: RelatedTransaction[];
  graph: GraphNode[];
  evidence: EvidenceRecord[];
  notes: InvestigationNote[];
  record: InvestigationRecord | null;
  /** Alerts naming this subject, so the workspace shows why it is being looked at. */
  alerts: Array<{ id: string; title: string; severity: string; createdAt: string }>;
  stats: {
    transactionCount: number;
    failedCount: number;
    disputeCount: number;
    totalPaise: string;
    firstSeen: string | null;
    lastSeen: string | null;
  };
}
