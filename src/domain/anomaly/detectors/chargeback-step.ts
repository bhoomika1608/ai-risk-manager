import { mean } from '@/domain/stats';
import { classifyByShift, isReportable } from '../classify';
import type { AnomalyFinding, BucketAggregate } from './types';

/**
 * Chargeback-rate step change, detected with a CUSUM-style running sum.
 *
 * Disputes are sparse, so a z-score over hourly buckets is meaningless. Accumulating the
 * excess over the historical mean instead lets a sustained small rise register, which is
 * exactly the shape a compromised card batch produces.
 */
export function detectChargebackStep(
  buckets: readonly BucketAggregate[],
  options: {
    historyBuckets?: number;
    slack?: number;
    decisionThreshold?: number;
    minBaseline?: number;
  } = {},
): AnomalyFinding[] {
  const historyBuckets = options.historyBuckets ?? 14;
  const slack = options.slack ?? 0.5;
  const decisionThreshold = options.decisionThreshold ?? 3;
  const minBaseline = options.minBaseline ?? 0.25;
  if (buckets.length <= historyBuckets) return [];

  const findings: AnomalyFinding[] = [];
  let cumulative = 0;
  let runStart: Date | null = null;

  for (let index = historyBuckets; index < buckets.length; index += 1) {
    const bucket = buckets[index];
    if (!bucket) continue;

    // Trailing baseline. Disputes take weeks to arrive, so the opening buckets of any
    // window are empty by construction; measuring against them would report the
    // dataset's own ramp-up as a chargeback surge.
    const baseline = mean(
      buckets.slice(index - historyBuckets, index).map((entry) => entry.disputes),
    );
    if (baseline < minBaseline) continue;

    cumulative = Math.max(0, cumulative + (bucket.disputes - baseline - slack));
    if (cumulative > 0 && !runStart) runStart = bucket.bucketStart;

    if (cumulative < decisionThreshold) {
      if (cumulative === 0) runStart = null;
      continue;
    }

    const observed = bucket.disputes;
    const shift = (observed - baseline) / baseline;
    const classification = classifyByShift(Math.max(shift, cumulative / decisionThreshold));
    if (!isReportable(classification)) continue;

    findings.push({
      type: 'CHARGEBACK_STEP',
      classification,
      windowStart: runStart ?? bucket.bucketStart,
      windowEnd: bucket.bucketEnd,
      observedValue: observed,
      baseline: Math.round(baseline * 100) / 100,
      deviation: Math.round(cumulative * 100) / 100,
      label: `Disputes accumulating above the usual rate of ${baseline.toFixed(2)} per day`,
      scope: bucket.scope ?? null,
      evidenceRefs: [],
    });

    // One finding per sustained run, not one per bucket while it persists.
    cumulative = 0;
    runStart = null;
  }

  return findings;
}
