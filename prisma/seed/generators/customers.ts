import { generateEmail } from '../identity.ts';
import type { Rng, IdFactory } from '../rng.ts';
import type { SeedCustomer } from '../types.ts';
import { CITIES, ID_SHAPES, MS_PER_DAY, SEGMENTS, VOLUMES } from '../world.ts';

/**
 * Customers, distributed across segments and cities. Tenure drives how much history a
 * customer has, which is what decides whether the engine can build a personal baseline
 * or has to fall back to portfolio baselines.
 */
export function generateCustomers(rng: Rng, ids: IdFactory, anchor: Date): SeedCustomer[] {
  const cityWeights = CITIES.map((city) => [city, city.weight] as const);
  const segmentWeights = SEGMENTS.map((segment) => [segment, segment.weight] as const);

  const customers: SeedCustomer[] = [];

  for (let index = 0; index < VOLUMES.customers; index += 1) {
    const segment = rng.weighted(segmentWeights);
    const city = rng.weighted(cityWeights);
    const email = generateEmail(rng, index);
    const [minTenure, maxTenure] = segment.tenureDays;
    const tenureDays = rng.int(minTenure, maxTenure);

    customers.push({
      id: ids.next(ID_SHAPES.customer.prefix, ID_SHAPES.customer.hex),
      externalId: `rzp_cust_${rng.hex(10)}`,
      emailMasked: email.masked,
      emailRoot: email.rootHash,
      country: city.country,
      city: city.name,
      segment: segment.key,
      tenureDays,
      createdAt: new Date(anchor.getTime() - tenureDays * MS_PER_DAY),
    });
  }

  return customers;
}
