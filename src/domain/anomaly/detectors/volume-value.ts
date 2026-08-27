import { mean, stdDev, zScore } from '@/domain/stats';
import { classifyByZScore, isReportable } from '../classify';
import type { AnomalyFinding, BucketAggregate } from './types';

/**
 * Transaction volume and value against their own recent history, bucket by bucket.
 * A quiet merchant suddenly busy is worth a look whether or not any single payment is.
 */
export function detectVolumeValueSpikes(
  buckets: readonly BucketAggregate[],
  options: { minHistory?: number } = {},
): AnomalyFinding[] {
  const minHistory = options.minHistory ?? 24;
  if (buckets.length <= minHistory) return [];

  const findings: AnomalyFinding[] = [];

  for (let index = minHistory; index < buckets.length; index += 1) {
    const bucket = buckets[index];
    if (!bucket) continue;

    const history = buckets.slice(Math.max(0, index - minHistory), index);
    const counts = history.map((entry) => entry.count);
    const average = mean(counts);
    const deviation = stdDev(counts);
    if (deviation <= 0) continue;

    const z = zScore(bucket.count, average, deviation);
    const classification = classifyByZScore(z);
    if (!isReportable(classification) || z <= 0) continue;

    findings.push({
      type: 'VOLUME_SPIKE',
      classification,
      windowStart: bucket.bucketStart,
      windowEnd: bucket.bucketEnd,
      observedValue: bucket.count,
      baseline: Math.round(average * 100) / 100,
      deviation: Math.round(z * 100) / 100,
      label: `${bucket.count} payments in the hour against a recent average of ${average.toFixed(1)}`,
      scope: bucket.scope ?? null,
      evidenceRefs: [],
    });
  }

  return findings;
}
