import { clamp } from '@/domain/stats';

/**
 * Severity normalisation (PRD RS-2).
 *
 * Every rule converts its observation into [0,1] through one of these documented
 * mappings rather than choosing a number. Keeping them here means the mapping a rule
 * uses is auditable, and two rules measuring the same kind of thing scale the same way.
 */

/**
 * Standard scores. Nothing below `floor` registers at all; `ceiling` is full severity.
 * Defaults follow the worked example in PRD RS-2: z of 2 is nothing, z of 6 is maximal.
 */
export function fromZScore(z: number, floor = 2, ceiling = 6): number {
  if (ceiling <= floor) return z >= ceiling ? 1 : 0;
  return clamp((z - floor) / (ceiling - floor), 0, 1);
}

/**
 * Counts measured against a threshold. At the threshold the severity is `atThreshold`,
 * rising to 1 at `saturationMultiple` times the threshold. A rule that fires at all
 * should register something, which is why this does not start at zero.
 */
export function fromCount(
  observed: number,
  threshold: number,
  saturationMultiple = 3,
  atThreshold = 0.35,
): number {
  if (observed < threshold) return 0;
  if (threshold <= 0) return 1;
  const ceiling = threshold * saturationMultiple;
  if (observed >= ceiling) return 1;
  const progress = (observed - threshold) / (ceiling - threshold);
  return clamp(atThreshold + progress * (1 - atThreshold), 0, 1);
}

/** Ratios such as a chargeback rate, scaled between a threshold and a saturation point. */
export function fromRatio(observed: number, threshold: number, saturation: number): number {
  if (observed < threshold) return 0;
  if (saturation <= threshold) return 1;
  return clamp(0.35 + ((observed - threshold) / (saturation - threshold)) * 0.65, 0, 1);
}

/**
 * A condition that is either true or not, with no magnitude to scale by. The value is
 * deliberately below 1 so a boolean rule cannot alone saturate the aggregate.
 */
export function fromBoolean(fired: boolean, severity = 0.7): number {
  return fired ? clamp(severity, 0, 1) : 0;
}

/** Multiples of a reference value, e.g. amount relative to a personal average. */
export function fromMultiple(
  observed: number,
  reference: number,
  threshold: number,
  saturation: number,
): number {
  if (reference <= 0) return 0;
  const multiple = observed / reference;
  if (multiple < threshold) return 0;
  if (saturation <= threshold) return 1;
  return clamp(0.35 + ((multiple - threshold) / (saturation - threshold)) * 0.65, 0, 1);
}
