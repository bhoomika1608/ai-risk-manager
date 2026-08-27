import type { AnomalyClassification } from '../classify';

/** Aggregate input the detectors run over. One row per time bucket, ascending. */
export interface BucketAggregate {
  bucketStart: Date;
  bucketEnd: Date;
  count: number;
  valuePaise: bigint;
  failed: number;
  captured: number;
  disputes: number;
  newDevices: number;
  /** Merchant category, when the series is scoped to one. */
  scope?: string;
  cities: string[];
}

export interface AnomalyFinding {
  type: string;
  classification: AnomalyClassification;
  windowStart: Date;
  windowEnd: Date;
  observedValue: number;
  baseline: number;
  deviation: number;
  label: string;
  scope: string | null;
  evidenceRefs: string[];
}
