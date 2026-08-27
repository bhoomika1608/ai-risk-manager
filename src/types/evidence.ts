/**
 * The evidence pack (Architecture.md §8) — everything an AI generation is allowed to see.
 *
 * Two rules the shape enforces:
 *  - `computed` holds every number the model may quote. It quotes them by naming a key,
 *    never by writing a figure.
 *  - `records` holds stable identifiers the model must cite. Nothing else is citable.
 *
 * No secret, no raw PII and nothing resembling card data appears here (Rules.md §7.16):
 * emails arrive masked, addresses hashed, and instruments as a type plus last four.
 */

export type EvidenceScopeType = 'PORTFOLIO' | 'TRANSACTION' | 'CUSTOMER' | 'DEVICE';
export type WindowLabel = '24h' | '7d' | '30d';

export interface MetricValue {
  /** Human label rendered beside the claim. */
  label: string;
  /** Display form, already formatted by the server. */
  display: string;
  /** Raw value, for the numeral cross-check. */
  raw: number | string;
}

export interface SignalSummary {
  ruleId: string;
  ruleName: string;
  observedValue: number;
  threshold: number;
  baseline: number | null;
  label: string;
  fires: number;
}

export interface AnomalySummary {
  type: string;
  classification: string;
  scope: string | null;
  observedValue: number;
  baseline: number;
  windowStart: string;
}

export interface TxnEvidence {
  id: string;
  amountDisplay: string;
  status: string;
  createdAt: string;
  geoCity: string;
  merchantCategory: string;
  score: number | null;
  band: string | null;
  deviceId: string | null;
  customerId: string;
}

export interface CustomerEvidence {
  id: string;
  emailMasked: string;
  city: string;
  segment: string;
  tenureDays: number;
  transactionCount: number;
}

export interface DeviceEvidence {
  id: string;
  type: string;
  os: string;
  firstSeenAt: string;
  distinctCustomers: number;
}

export interface AlertEvidence {
  id: string;
  title: string;
  severity: string;
  entityType: string;
  entityId: string;
  createdAt: string;
}

export interface LinkEvidence {
  fromId: string;
  toId: string;
  linkType: string;
}

export interface EvidencePack {
  scope: { type: EvidenceScopeType; id?: string };
  window: { start: string; end: string; label: WindowLabel };
  computed: {
    metrics: Record<string, MetricValue>;
    topSignals: SignalSummary[];
    anomalies: AnomalySummary[];
  };
  records: {
    transactions: TxnEvidence[];
    customers: CustomerEvidence[];
    devices: DeviceEvidence[];
    alerts: AlertEvidence[];
    links: LinkEvidence[];
  };
  /** Computed from evidence completeness, injected — never chosen by the model. */
  confidence: number;
  /** Whether evidence was dropped to fit the context budget; disclosed in the response. */
  truncated: boolean;
  /** sha256 of the canonical JSON, stored with the generation. */
  hash: string;
}

/** Every identifier the model is permitted to cite. */
export function citableIds(pack: EvidencePack): Set<string> {
  const ids = new Set<string>();
  for (const record of pack.records.transactions) ids.add(record.id);
  for (const record of pack.records.customers) ids.add(record.id);
  for (const record of pack.records.devices) ids.add(record.id);
  for (const record of pack.records.alerts) ids.add(record.id);
  return ids;
}

/** Every numeric literal the model is permitted to reproduce. */
export function quotableNumbers(pack: EvidencePack): Set<string> {
  const values = new Set<string>();

  const add = (value: number | string | null) => {
    if (value === null) return;
    const text = String(value);
    values.add(text);
    const numeric = Number(text.replace(/[^0-9.-]/g, ''));
    if (Number.isFinite(numeric)) {
      values.add(String(numeric));
      values.add(String(Math.round(numeric)));
    }
  };

  for (const metric of Object.values(pack.computed.metrics)) {
    add(metric.raw);
    add(metric.display);
  }
  for (const signal of pack.computed.topSignals) {
    add(signal.observedValue);
    add(signal.threshold);
    add(signal.baseline);
    add(signal.fires);
  }
  for (const anomaly of pack.computed.anomalies) {
    add(anomaly.observedValue);
    add(anomaly.baseline);
  }
  for (const record of pack.records.transactions) {
    add(record.score);
    add(record.amountDisplay);
  }
  for (const record of pack.records.customers) {
    add(record.tenureDays);
    add(record.transactionCount);
  }
  for (const record of pack.records.devices) add(record.distinctCustomers);

  return values;
}
