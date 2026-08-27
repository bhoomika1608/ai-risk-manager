import { MS_PER_HOUR } from '@/domain/stats/windows';

/**
 * Why one payment is related to another (PRD §6.5).
 *
 * Deterministic and explainable: every relation carries the reasons that produced it and
 * a sentence naming them, so an analyst is never shown a "related" row without being told
 * what the relationship is. No similarity model, no opaque score.
 */

export const RELATION_REASONS = ['DEVICE', 'GEO', 'AMOUNT_BAND', 'TIMING', 'CUSTOMER'] as const;
export type RelationReason = (typeof RELATION_REASONS)[number];

export interface RelatableTransaction {
  id: string;
  customerId: string;
  deviceId: string | null;
  amountPaise: bigint;
  geoCity: string;
  createdAt: Date;
}

export interface RelationParams {
  /** Payments within this window of the subject count as contemporaneous. */
  timingWindowMs: number;
  /** Amounts within this fraction of the subject's count as the same band. */
  amountTolerance: number;
}

export const DEFAULT_RELATION_PARAMS: RelationParams = {
  timingWindowMs: 6 * MS_PER_HOUR,
  amountTolerance: 0.15,
};

/**
 * Strongest reason first. A shared device is near-proof of a common actor; sharing an
 * hour and a price is the weakest of the four and means little on its own.
 */
const REASON_RANK: Record<RelationReason, number> = {
  DEVICE: 5,
  CUSTOMER: 4,
  GEO: 2,
  AMOUNT_BAND: 2,
  TIMING: 1,
};

const REASON_PHRASE: Record<RelationReason, (subject: RelatableTransaction) => string> = {
  DEVICE: (subject) => `same device ${subject.deviceId ?? ''}`.trim(),
  CUSTOMER: (subject) => `same customer ${subject.customerId}`,
  GEO: (subject) => `same location ${subject.geoCity}`,
  AMOUNT_BAND: () => 'a near-identical amount',
  TIMING: () => 'within hours of it',
};

export function relationReasons(
  subject: RelatableTransaction,
  candidate: RelatableTransaction,
  params: RelationParams = DEFAULT_RELATION_PARAMS,
): RelationReason[] {
  if (candidate.id === subject.id) return [];

  const reasons: RelationReason[] = [];

  if (subject.deviceId !== null && candidate.deviceId === subject.deviceId) {
    reasons.push('DEVICE');
  }
  if (candidate.customerId === subject.customerId) {
    reasons.push('CUSTOMER');
  }
  if (candidate.geoCity === subject.geoCity) {
    reasons.push('GEO');
  }
  if (withinAmountBand(subject.amountPaise, candidate.amountPaise, params.amountTolerance)) {
    reasons.push('AMOUNT_BAND');
  }
  if (
    Math.abs(candidate.createdAt.getTime() - subject.createdAt.getTime()) <= params.timingWindowMs
  ) {
    reasons.push('TIMING');
  }

  return reasons.sort((a, b) => REASON_RANK[b] - REASON_RANK[a]);
}

/** Relative comparison, so the tolerance means the same thing at ₹50 and at ₹5,00,000. */
export function withinAmountBand(subject: bigint, candidate: bigint, tolerance: number): boolean {
  if (subject <= 0n) return candidate === subject;
  const difference = subject > candidate ? subject - candidate : candidate - subject;
  // Integer arithmetic throughout: money never touches a float (Rules.md §3).
  const allowed = (subject * BigInt(Math.round(tolerance * 10_000))) / 10_000n;
  return difference <= allowed;
}

export function relationStrength(reasons: readonly RelationReason[]): number {
  return reasons.reduce((total, reason) => total + REASON_RANK[reason], 0);
}

/** "Shares the same device dev_7f31 and a near-identical amount." */
export function explainRelation(
  subject: RelatableTransaction,
  reasons: readonly RelationReason[],
): string {
  if (reasons.length === 0) return 'No shared attributes.';

  const phrases = reasons.map((reason) => REASON_PHRASE[reason](subject));
  const listed =
    phrases.length === 1
      ? phrases[0]
      : `${phrases.slice(0, -1).join(', ')} and ${phrases[phrases.length - 1]}`;

  return `Shares ${listed ?? ''}.`;
}

export interface RankedRelation<T> {
  transaction: T;
  reasons: RelationReason[];
  strength: number;
  explanation: string;
}

/**
 * Ranks candidates by how strongly they relate to the subject. Ties break on identifier
 * so the same evidence always presents in the same order.
 */
export function rankRelated<T extends RelatableTransaction>(
  subject: RelatableTransaction,
  candidates: readonly T[],
  params: RelationParams = DEFAULT_RELATION_PARAMS,
): Array<RankedRelation<T>> {
  return candidates
    .map((candidate) => {
      const reasons = relationReasons(subject, candidate, params);
      return {
        transaction: candidate,
        reasons,
        strength: relationStrength(reasons),
        explanation: explainRelation(subject, reasons),
      };
    })
    .filter((entry) => entry.reasons.length > 0)
    .sort(
      (a, b) =>
        b.strength - a.strength ||
        Math.abs(a.transaction.createdAt.getTime() - subject.createdAt.getTime()) -
          Math.abs(b.transaction.createdAt.getTime() - subject.createdAt.getTime()) ||
        (a.transaction.id < b.transaction.id ? -1 : 1),
    );
}
