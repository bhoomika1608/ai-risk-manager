import { haversineKm } from '@/domain/stats';
import { MS_PER_HOUR } from '@/domain/stats/windows';
import { fromBoolean, fromMultiple } from '../normalize';
import type { RuleDefinition } from '../types';

/**
 * Geography rules. The first asks whether a location is new for this customer; the
 * second asks whether the journey between two payments is physically possible.
 */

export const GEO_MISMATCH: RuleDefinition<{ minHistory: number; severity: number }> = {
  id: 'GEO_MISMATCH',
  name: 'Payment from an unfamiliar location',
  description:
    'The payment comes from a city the customer has never transacted from before, and they have enough history for that to be meaningful.',
  category: 'GEO',
  severity: 'LOW',
  weight: 12,
  alertScope: 'CUSTOMER',
  params: { minHistory: 5, severity: 0.6 },

  evaluate(context, params = GEO_MISMATCH.params) {
    const prior = context.recentTransactions.filter(
      (t) => t.createdAt < context.transaction.createdAt,
    );
    if (prior.length < params.minHistory) return null;

    const knownCities = new Set(prior.map((t) => t.geoCity));
    knownCities.add(context.customer.city);
    if (knownCities.has(context.transaction.geoCity)) return null;

    return {
      ruleId: GEO_MISMATCH.id,
      normalizedSeverity: fromBoolean(true, params.severity),
      observedValue: knownCities.size,
      threshold: params.minHistory,
      baseline: knownCities.size,
      label: `First payment from ${context.transaction.geoCity}; ${knownCities.size} locations seen before`,
      evidenceRefs: [context.transaction.id, context.customer.id],
    };
  },
};

export const GEO_IMPOSSIBLE_TRAVEL: RuleDefinition<{
  maxSpeedKmh: number;
  saturationMultiple: number;
  minDistanceKm: number;
}> = {
  id: 'GEO_IMPOSSIBLE_TRAVEL',
  name: 'Impossible travel between consecutive payments',
  description:
    'Two consecutive payments are far enough apart, soon enough, that the customer would have had to travel faster than 900 km/h to make both.',
  category: 'GEO',
  severity: 'CRITICAL',
  weight: 22,
  alertScope: 'CUSTOMER',
  params: { maxSpeedKmh: 900, saturationMultiple: 4, minDistanceKm: 200 },

  evaluate(context, params = GEO_IMPOSSIBLE_TRAVEL.params) {
    const { transaction } = context;

    const previous = context.recentTransactions
      .filter((t) => t.createdAt < transaction.createdAt)
      .at(-1);
    if (!previous) return null;

    const distanceKm = haversineKm(previous, transaction);
    if (distanceKm < params.minDistanceKm) return null;

    const hours = (transaction.createdAt.getTime() - previous.createdAt.getTime()) / MS_PER_HOUR;
    if (hours <= 0) return null;

    const impliedSpeed = distanceKm / hours;
    if (impliedSpeed <= params.maxSpeedKmh) return null;

    return {
      ruleId: GEO_IMPOSSIBLE_TRAVEL.id,
      normalizedSeverity: fromMultiple(
        impliedSpeed,
        params.maxSpeedKmh,
        1,
        params.saturationMultiple,
      ),
      observedValue: Math.round(impliedSpeed),
      threshold: params.maxSpeedKmh,
      baseline: null,
      label: `${previous.geoCity} to ${transaction.geoCity}, ${Math.round(distanceKm)} km in ${Math.round(hours * 60)} minutes`,
      evidenceRefs: [transaction.id, previous.id, context.customer.id],
    };
  },
};
