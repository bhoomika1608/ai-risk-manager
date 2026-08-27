import { mean, stdDev, zScore } from '@/domain/stats';
import { classifyByZScore, isReportable } from '../classify';
import type { AnomalyFinding, BucketAggregate } from './types';

/**
 * First-seen devices arriving faster than usual. Legitimate growth adds devices
 * steadily; an account-takeover wave or a bot fleet adds them in a clump.
 */
export function detectNewDeviceBurst(
  buckets: readonly BucketAggregate[],
  options: { historyBuckets?: number; minDevices?: number } = {},
): AnomalyFinding[] {
  const historyBuckets = options.historyBuckets ?? 14;
  const minDevices = options.minDevices ?? 3;
  if (buckets.length <= historyBuckets) return [];

  const findings: AnomalyFinding[] = [];

  for (let index = historyBuckets; index < buckets.length; index += 1) {
    const bucket = buckets[index];
    if (!bucket || bucket.newDevices < minDevices) continue;

    const history = buckets.slice(index - historyBuckets, index).map((entry) => entry.newDevices);
    const average = mean(history);
    const deviation = stdDev(history);
    if (deviation <= 0) continue;

    const z = zScore(bucket.newDevices, average, deviation);
    const classification = classifyByZScore(z);
    if (!isReportable(classification) || z <= 0) continue;

    findings.push({
      type: 'NEW_DEVICE_BURST',
      classification,
      windowStart: bucket.bucketStart,
      windowEnd: bucket.bucketEnd,
      observedValue: bucket.newDevices,
      baseline: Math.round(average * 100) / 100,
      deviation: Math.round(z * 100) / 100,
      label: `${bucket.newDevices} devices seen for the first time against a usual ${average.toFixed(1)}`,
      scope: bucket.scope ?? null,
      evidenceRefs: [],
    });
  }

  return findings;
}
