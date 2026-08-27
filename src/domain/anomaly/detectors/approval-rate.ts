import { ewma, rateShift } from '@/domain/stats';
import { classifyByShift, isReportable } from '../classify';
import type { AnomalyFinding, BucketAggregate } from './types';

/**
 * Failure-rate drift against an exponentially weighted baseline.
 *
 * Two details decide whether this works. First, the smoothing runs over failure and
 * attempt *counts* separately and divides at the end, rather than over per-bucket rates:
 * a quiet hour with one payment would otherwise carry the same weight as a busy hour
 * with forty, and in a low-volume merchant category that drags the baseline to nothing.
 *
 * Second, a raised rate has to be statistically significant, not merely large. Two
 * declines out of eight is a 25% failure rate and means nothing; the binomial test is
 * what separates that from a real fault.
 */
export function detectApprovalRateDrift(
  buckets: readonly BucketAggregate[],
  options: {
    alpha?: number;
    minHistory?: number;
    minAttempts?: number;
    minBaselineAttempts?: number;
    minZScore?: number;
    minBaselineRate?: number;
  } = {},
): AnomalyFinding[] {
  const alpha = options.alpha ?? 0.3;
  const minHistory = options.minHistory ?? 12;
  const minAttempts = options.minAttempts ?? 20;
  const minBaselineAttempts = options.minBaselineAttempts ?? 25;
  const minZScore = options.minZScore ?? 3.5;
  // Below this the baseline is indistinguishable from "no failures observed yet", and
  // every subsequent decline reads as an infinite increase.
  const minBaselineRate = options.minBaselineRate ?? 0.005;
  if (buckets.length <= minHistory) return [];

  const smoothedFailures = ewma(
    buckets.map((bucket) => bucket.failed),
    alpha,
  );
  const smoothedAttempts = ewma(
    buckets.map((bucket) => bucket.count),
    alpha,
  );

  const findings: AnomalyFinding[] = [];

  for (let index = minHistory; index < buckets.length; index += 1) {
    const bucket = buckets[index];
    if (!bucket || bucket.count < minAttempts) continue;

    // Levels from before this bucket, so a surge cannot raise the baseline it is
    // measured against.
    const priorFailures = smoothedFailures[index - 1];
    const priorAttempts = smoothedAttempts[index - 1];
    if (priorFailures === undefined || priorAttempts === undefined) continue;

    const historyAttempts = buckets
      .slice(Math.max(0, index - minHistory), index)
      .reduce((sum, entry) => sum + entry.count, 0);
    if (historyAttempts < minBaselineAttempts || priorAttempts <= 0) continue;

    const baselineRate = priorFailures / priorAttempts;
    if (baselineRate < minBaselineRate || baselineRate >= 1) continue;

    const expected = bucket.count * baselineRate;
    const spread = Math.sqrt(bucket.count * baselineRate * (1 - baselineRate));
    if (spread <= 0) continue;

    const z = (bucket.failed - expected) / spread;
    if (z < minZScore) continue;

    const observed = bucket.failed / bucket.count;
    const shift = rateShift(observed, baselineRate);
    const classification = classifyByShift(shift);
    if (!isReportable(classification)) continue;

    findings.push({
      type: 'FAILURE_RATE_SHIFT',
      classification,
      windowStart: bucket.bucketStart,
      windowEnd: bucket.bucketEnd,
      observedValue: Math.round(observed * 1000) / 1000,
      baseline: Math.round(baselineRate * 1000) / 1000,
      deviation: Math.round(shift * 100) / 100,
      label: `Failure rate ${(observed * 100).toFixed(1)}% against a recent ${(baselineRate * 100).toFixed(1)}%${bucket.scope ? ` in ${bucket.scope}` : ''}`,
      scope: bucket.scope ?? null,
      evidenceRefs: [],
    });
  }

  return findings;
}
