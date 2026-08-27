import { distribution, populationStabilityIndex } from '@/domain/stats';
import { classifyByPsi, isReportable } from '../classify';
import type { AnomalyFinding, BucketAggregate } from './types';

/**
 * Geographic mix drift. Where payments come from is normally stable week to week; a
 * sudden change in the mix can precede fraud that no single payment reveals.
 */
export function detectGeoMixShift(
  buckets: readonly BucketAggregate[],
  options: { historyBuckets?: number; minSample?: number } = {},
): AnomalyFinding[] {
  const historyBuckets = options.historyBuckets ?? 24;
  const minSample = options.minSample ?? 50;
  if (buckets.length <= historyBuckets) return [];

  const findings: AnomalyFinding[] = [];

  for (let index = historyBuckets; index < buckets.length; index += 1) {
    const bucket = buckets[index];
    if (!bucket || bucket.cities.length < minSample) continue;

    const history = buckets.slice(index - historyBuckets, index).flatMap((entry) => entry.cities);
    if (history.length < minSample) continue;

    const psi = populationStabilityIndex(distribution(bucket.cities), distribution(history));
    const classification = classifyByPsi(psi);
    if (!isReportable(classification)) continue;

    findings.push({
      type: 'GEO_MIX_SHIFT',
      classification,
      windowStart: bucket.bucketStart,
      windowEnd: bucket.bucketEnd,
      observedValue: Math.round(psi * 1000) / 1000,
      baseline: 0,
      deviation: Math.round(psi * 1000) / 1000,
      label: `Geographic mix shifted (population stability index ${psi.toFixed(2)})`,
      scope: bucket.scope ?? null,
      evidenceRefs: [],
    });
  }

  return findings;
}
