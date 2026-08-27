/**
 * Pure statistical primitives (Architecture.md §5).
 *
 * Every risk number in the product is ultimately produced here. Nothing in this module
 * performs I/O, reads a clock, or uses randomness — that is what makes scores
 * reproducible (Rules.md §8.1).
 */

export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Sample standard deviation. Returns 0 for fewer than two observations. */
export function stdDev(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const average = mean(values);
  const variance =
    values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/**
 * Standard score. A zero spread would divide by zero, so it returns 0 — a distribution
 * with no variance cannot describe any observation as unusual.
 */
export function zScore(value: number, average: number, deviation: number): number {
  if (deviation <= 0) return 0;
  return (value - average) / deviation;
}

/** Linear-interpolated percentile. `p` is a fraction in [0,1]. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const position = clamp(p, 0, 1) * (sorted.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const low = sorted[lower] ?? 0;
  const high = sorted[upper] ?? low;
  return low + (high - low) * (position - lower);
}

/**
 * Exponentially weighted moving average. `alpha` is the weight of the newest
 * observation; higher reacts faster and is noisier.
 */
export function ewma(series: readonly number[], alpha: number): number[] {
  const weight = clamp(alpha, 0, 1);
  const out: number[] = [];
  let previous = series[0] ?? 0;
  for (const value of series) {
    previous = weight * value + (1 - weight) * previous;
    out.push(previous);
  }
  return out;
}

/**
 * Largest number of events falling inside any window of `windowMs` that ends at one of
 * the events. Expects ascending timestamps; the caller owns ordering.
 */
export function rollingCount(timestampsMs: readonly number[], windowMs: number): number {
  let best = 0;
  let start = 0;
  for (let end = 0; end < timestampsMs.length; end += 1) {
    const endTime = timestampsMs[end] ?? 0;
    while ((timestampsMs[start] ?? 0) < endTime - windowMs) start += 1;
    best = Math.max(best, end - start + 1);
  }
  return best;
}

/**
 * Relative change of a rate against its baseline. A zero baseline has no meaningful
 * ratio, so any positive current rate reports as a full step rather than infinity.
 */
export function rateShift(current: number, baseline: number): number {
  if (baseline <= 0) return current > 0 ? 1 : 0;
  return (current - baseline) / baseline;
}

const EARTH_RADIUS_KM = 6_371;

export function haversineKm(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(to.lat - from.lat);
  const dLon = toRadians(to.lon - from.lon);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Population stability index between two distributions given as category shares.
 * Used for geographic mix drift; above 0.25 is conventionally a material shift.
 */
export function populationStabilityIndex(
  current: ReadonlyMap<string, number>,
  baseline: ReadonlyMap<string, number>,
): number {
  const categories = new Set([...current.keys(), ...baseline.keys()]);
  const floor = 0.0001;
  let psi = 0;
  for (const category of categories) {
    const c = Math.max(current.get(category) ?? 0, floor);
    const b = Math.max(baseline.get(category) ?? 0, floor);
    psi += (c - b) * Math.log(c / b);
  }
  return psi;
}

/** Shares summing to 1, keyed by category. */
export function distribution(values: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const total = values.length || 1;
  const shares = new Map<string, number>();
  for (const [key, count] of counts) shares.set(key, count / total);
  return shares;
}
