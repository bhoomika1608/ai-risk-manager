/**
 * Anomaly classification (Architecture.md §5). Thresholds are published here rather than
 * chosen per detector, so "Suspicious" means the same distance from normal everywhere.
 */

export type AnomalyClassification = 'NORMAL' | 'SUSPICIOUS' | 'HIGH_RISK' | 'CRITICAL';

/** Standard-score boundaries used by the z-score based detectors. */
export const Z_THRESHOLDS = {
  SUSPICIOUS: 2.5,
  HIGH_RISK: 3.5,
  CRITICAL: 5,
} as const;

export function classifyByZScore(z: number): AnomalyClassification {
  const magnitude = Math.abs(z);
  if (magnitude >= Z_THRESHOLDS.CRITICAL) return 'CRITICAL';
  if (magnitude >= Z_THRESHOLDS.HIGH_RISK) return 'HIGH_RISK';
  if (magnitude >= Z_THRESHOLDS.SUSPICIOUS) return 'SUSPICIOUS';
  return 'NORMAL';
}

/** Relative-change boundaries, for rates whose baseline standard deviation is unstable. */
export const SHIFT_THRESHOLDS = {
  SUSPICIOUS: 1.0,
  HIGH_RISK: 2.5,
  CRITICAL: 4.0,
} as const;

export function classifyByShift(relativeChange: number): AnomalyClassification {
  if (relativeChange >= SHIFT_THRESHOLDS.CRITICAL) return 'CRITICAL';
  if (relativeChange >= SHIFT_THRESHOLDS.HIGH_RISK) return 'HIGH_RISK';
  if (relativeChange >= SHIFT_THRESHOLDS.SUSPICIOUS) return 'SUSPICIOUS';
  return 'NORMAL';
}

/** Population stability index boundaries; 0.25 is the conventional material-shift line. */
export const PSI_THRESHOLDS = {
  SUSPICIOUS: 0.25,
  HIGH_RISK: 0.4,
  CRITICAL: 0.6,
} as const;

export function classifyByPsi(psi: number): AnomalyClassification {
  if (psi >= PSI_THRESHOLDS.CRITICAL) return 'CRITICAL';
  if (psi >= PSI_THRESHOLDS.HIGH_RISK) return 'HIGH_RISK';
  if (psi >= PSI_THRESHOLDS.SUSPICIOUS) return 'SUSPICIOUS';
  return 'NORMAL';
}

export function isReportable(classification: AnomalyClassification): boolean {
  return classification !== 'NORMAL';
}
