/**
 * Shared contracts between server and components (Rules.md §3). Zero dependencies:
 * nothing here may import a framework, an ORM model, or a service.
 */

/** Closed error-code enum from Architecture.md §11. The only codes a client ever sees. */
export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_FAILED',
  'RATE_LIMITED',
  'AI_UNAVAILABLE',
  'AI_MALFORMED',
  'AI_UNGROUNDED',
  'CONFLICT',
  'INTERNAL',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Canonical risk bands. Persisted as `RiskScore.band`; drives every severity token. */
export const RISK_BANDS = ['LOW', 'ELEVATED', 'HIGH', 'CRITICAL'] as const;
export type RiskBand = (typeof RISK_BANDS)[number];

/**
 * Alert severity. Maps onto the risk-band tokens per Design.md §2.5:
 * CRITICAL→Critical, HIGH→High, MEDIUM→Elevated, LOW→Low.
 */
export const ALERT_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

/** Access roles. VIEWER ⊂ ANALYST ⊂ MANAGER (Architecture.md §10). */
export const ROLES = ['VIEWER', 'ANALYST', 'MANAGER'] as const;
export type Role = (typeof ROLES)[number];

/** Uniform API envelope (Rules.md §5). */
export type ApiResponse<T> = { data: T } | { error: { code: ErrorCode; message: string } };

export interface Page<T> {
  items: T[];
  total: number;
  offset: number;
  limit: number;
}
