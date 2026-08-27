import type { RiskBand } from '@/types';

/**
 * Risk engine contracts (Architecture.md §5).
 *
 * Everything here is plain data. `domain/` never imports Prisma, Next or the AI SDK —
 * the ScoringService assembles these inputs and persists the outputs.
 */

export type RuleCategory =
  | 'VELOCITY'
  | 'AMOUNT'
  | 'GEO'
  | 'DEVICE'
  | 'PAYMENT_METHOD'
  | 'BEHAVIOURAL'
  | 'CHARGEBACK'
  | 'FAILURE'
  | 'NETWORK';

export type RuleSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

/** A stable identifier for a record that evidences a signal. */
export type EvidenceRef = string;

/**
 * Which entity an alert for this rule is about. It decides how repeated fires collapse:
 * a customer tripping the same rule four times in an hour is one alert, not four.
 */
export type AlertScope = 'CUSTOMER' | 'DEVICE' | 'TRANSACTION' | 'COHORT';

export type TransactionStatus = 'CREATED' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'REFUNDED';

export interface TxnInput {
  id: string;
  customerId: string;
  deviceId: string | null;
  paymentMethodId: string;
  amountPaise: bigint;
  status: TransactionStatus;
  createdAt: Date;
  ipSubnet: string;
  geoCountry: string;
  geoCity: string;
  lat: number;
  lon: number;
  attemptNumber: number;
  merchantCategory: string;
}

export interface CustomerInput {
  id: string;
  createdAt: Date;
  country: string;
  city: string;
  segment: string;
  tenureDays: number;
}

export interface DeviceInput {
  id: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
}

export interface PaymentMethodInput {
  id: string;
  type: string;
  fingerprint: string;
  binCountry: string | null;
  /** First time this customer used the instrument, from their own history. */
  firstUsedAt: Date | null;
}

/** How a device has been used up to the moment being scored. */
export interface DeviceUsage {
  deviceId: string;
  firstSeenAt: Date;
  /** Distinct customers transacting on this device inside the trailing 7 days. */
  distinctCustomers7d: number;
  distinctCustomerIds: string[];
}

export interface DisputeInput {
  id: string;
  transactionId: string;
  amountPaise: bigint;
  reasonCode: string;
  openedAt: Date;
}

/**
 * A connected group of customers linked by shared device, network, instrument or
 * identity. Supplied by the graph layer; rules never traverse the graph themselves.
 */
export interface ClusterInfo {
  memberIds: string[];
  size: number;
  /** Hours between the first and last member account being created. */
  formationSpanHours: number;
  linkTypes: string[];
}

/** Disputes sharing one attribute with the scored customer's recent disputes. */
export interface DisputeCohort {
  attribute: 'BIN_COUNTRY' | 'GEO_CITY' | 'DEVICE';
  value: string;
  disputeIds: string[];
  count: number;
  /** Payments that could belong to the disputed batch, given the chargeback lag. */
  exposureWindow: { start: Date; end: Date };
}

/** Distribution statistics for one metric over one scope (Architecture.md §6). */
export interface BaselineStats {
  metric: string;
  mean: number;
  stdDev: number;
  p90: number;
  p95: number;
  sampleSize: number;
  windowDays: number;
}

export interface EvaluationContext {
  transaction: TxnInput;
  customer: CustomerInput;
  /**
   * The customer's own transaction-amount baseline, or null when their history is too
   * thin to support one (PRD RS-3). Rules fall back to the portfolio baseline and the
   * score's confidence drops.
   */
  customerBaseline: BaselineStats | null;
  /** Per-customer baselines for the metrics beyond amount, when available. */
  customerCountBaseline: BaselineStats | null;
  customerFailureBaseline: BaselineStats | null;
  portfolioBaseline: BaselineStats;
  portfolioCountBaseline: BaselineStats;
  portfolioFailureBaseline: BaselineStats;
  /** The customer's transactions over the trailing 90 days, ascending by time. */
  recentTransactions: TxnInput[];
  device: DeviceInput | null;
  deviceUsage: DeviceUsage | null;
  /** Transactions on the same device, ascending — card testing spans many accounts. */
  deviceTransactions: TxnInput[];
  paymentMethod: PaymentMethodInput | null;
  disputes: DisputeInput[];
  disputeCohort: DisputeCohort | null;
  cluster: ClusterInfo | null;
  /** Injected. A rule must never read the clock (Rules.md §8.1). */
  now: Date;
}

export interface SignalResult {
  ruleId: string;
  /** [0,1], from the rule's documented mapping (PRD RS-2). */
  normalizedSeverity: number;
  observedValue: number;
  threshold: number;
  baseline: number | null;
  /** Plain English, rendered verbatim beside the numbers. */
  label: string;
  evidenceRefs: EvidenceRef[];
  /**
   * The shared attribute this finding is about, for rules whose subject is a set rather
   * than an entity. Alerts group on it, so one compromised BIN range is one queue item
   * and not one per affected customer.
   */
  groupKey?: string;
}

export interface RuleDefinition<P extends Record<string, number> = Record<string, number>> {
  id: string;
  name: string;
  /** Plain English, understandable by a non-engineer, shown verbatim in the Rules UI. */
  description: string;
  category: RuleCategory;
  severity: RuleSeverity;
  weight: number;
  alertScope: AlertScope;
  /** Tunable thresholds. Magic numbers inside evaluate() are forbidden (Rules.md §8.4). */
  params: P;
  /**
   * `params` defaults to the rule's own values; the scoring pass passes the tuned set
   * from the Rule table so a threshold change takes effect without a redeploy.
   */
  evaluate(context: EvaluationContext, params?: P): SignalResult | null;
}

/** A scored transaction and the decomposition that justifies it. */
export interface ScoreResult {
  score: number;
  band: RiskBand;
  confidence: number;
  signals: SignalResult[];
  ruleSetVersion: string;
}
