import { generateNetworkOrigin } from '../identity.ts';
import type { Rng, IdFactory } from '../rng.ts';
import type { SeedCustomer, SeedTransaction, TransactionStatus } from '../types.ts';
import type { City } from '../world.ts';
import {
  CITIES,
  DIURNAL_WEIGHTS,
  ID_SHAPES,
  MERCHANT_CATEGORIES,
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  RATES,
  SEGMENTS,
  VOLUMES,
  WEEKDAY_WEIGHTS,
  cityByName,
} from '../world.ts';

const IST_OFFSET_MS = 5.5 * MS_PER_HOUR;
const MIN_AMOUNT_PAISE = 1_000n;

/** How much a segment's typical basket differs from the category median. */
const SEGMENT_AMOUNT_FACTOR: Record<string, number> = {
  new: 0.75,
  occasional: 0.9,
  regular: 1.0,
  high_value: 1.8,
};

interface TimeSlot {
  startMs: number;
  weight: number;
}

interface Trip {
  startMs: number;
  endMs: number;
  city: City;
}

/**
 * Customers travel in stretches, not per transaction.
 *
 * Drawing an independent city for each payment would scatter a customer across the
 * country hour by hour, which is not how anyone behaves — and it would manufacture
 * impossible-travel pairs everywhere, making that signal untestable against real noise.
 * Instead each customer takes a few multi-day trips and pays from wherever they are.
 */
function planTrips(rng: Rng, home: City, anchor: Date): Trip[] {
  if (!rng.bool(RATES.customerTravels)) return [];

  const windowStartMs = anchor.getTime() - VOLUMES.days * MS_PER_DAY;
  const destinations = CITIES.filter((city) => city.name !== home.name).map(
    (city) => [city, city.weight] as const,
  );

  const trips: Trip[] = [];
  for (let index = 0; index < rng.int(1, 3); index += 1) {
    const startMs = windowStartMs + Math.floor(rng.next() * VOLUMES.days * MS_PER_DAY);
    const lengthDays = rng.int(2, 9);
    trips.push({
      startMs,
      endMs: startMs + lengthDays * MS_PER_DAY,
      city: rng.weighted(destinations),
    });
  }
  return trips.sort((a, b) => a.startMs - b.startMs);
}

function cityAt(trips: readonly Trip[], home: City, atMs: number): City {
  for (const trip of trips) {
    if (atMs >= trip.startMs && atMs <= trip.endMs) return trip.city;
  }
  return home;
}

/**
 * Hourly slots across the window, weighted by weekday and hour of day in IST. Sampling
 * from this rather than uniformly is what gives the dataset a believable rhythm — and
 * a rhythm is what makes a velocity spike detectable as an outlier at all.
 */
function buildTimeSlots(
  anchor: Date,
  diurnal: readonly number[],
  weekday: readonly number[],
): { slots: TimeSlot[]; cumulative: number[]; total: number } {
  const windowStartMs = anchor.getTime() - VOLUMES.days * MS_PER_DAY;
  const slots: TimeSlot[] = [];
  const cumulative: number[] = [];
  let total = 0;

  for (let hour = 0; hour < VOLUMES.days * 24; hour += 1) {
    const startMs = windowStartMs + hour * MS_PER_HOUR;
    const ist = new Date(startMs + IST_OFFSET_MS);
    const weight = (diurnal[ist.getUTCHours()] ?? 1) * (weekday[ist.getUTCDay()] ?? 1);
    total += weight;
    slots.push({ startMs, weight });
    cumulative.push(total);
  }

  return { slots, cumulative, total };
}

function sampleSlotMs(rng: Rng, slots: TimeSlot[], cumulative: number[], total: number): number {
  const target = rng.next() * total;
  let low = 0;
  let high = cumulative.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((cumulative[mid] ?? 0) < target) low = mid + 1;
    else high = mid;
  }
  const slot = slots[low];
  if (!slot) throw new Error('Time slot sampling fell outside the generated window');
  return slot.startMs + Math.floor(rng.next() * MS_PER_HOUR);
}

export interface TransactionGeneratorInput {
  rng: Rng;
  ids: IdFactory;
  anchor: Date;
  customers: SeedCustomer[];
  devicesByCustomer: Map<string, string[]>;
  methodsByCustomer: Map<string, { id: string }[]>;
}

export function generateTransactions(input: TransactionGeneratorInput): SeedTransaction[] {
  const { rng, ids, anchor, customers, devicesByCustomer, methodsByCustomer } = input;

  const { slots, cumulative, total } = buildTimeSlots(anchor, DIURNAL_WEIGHTS, WEEKDAY_WEIGHTS);

  const categoryWeights = MERCHANT_CATEGORIES.map(
    (category) => [category, category.weight] as const,
  );
  const segmentActivity = new Map<string, number>(
    SEGMENTS.map((segment) => [segment.key, segment.monthlyTransactions]),
  );

  // Scale per-customer activity so the portfolio lands on the configured volume.
  const rawDemand = customers.reduce(
    (sum, customer) => sum + (segmentActivity.get(customer.segment) ?? 3) * (VOLUMES.days / 30),
    0,
  );
  const scale = VOLUMES.baselineTransactions / rawDemand;

  const transactions: SeedTransaction[] = [];

  for (const customer of customers) {
    const monthly = segmentActivity.get(customer.segment) ?? 3;
    const expected = monthly * (VOLUMES.days / 30) * scale;
    // Poisson-ish: fractional expectation becomes a probabilistic extra transaction.
    const count = Math.floor(expected) + (rng.bool(expected % 1) ? 1 : 0);
    if (count === 0) continue;

    const devices = devicesByCustomer.get(customer.id) ?? [];
    const methods = methodsByCustomer.get(customer.id) ?? [];
    if (methods.length === 0) continue;

    const home = cityByName(customer.city);
    const trips = planTrips(rng, home, anchor);

    for (let index = 0; index < count; index += 1) {
      const createdAt = sampleTimestampForCustomer(rng, customer, anchor, slots, cumulative, total);
      const category = rng.weighted(categoryWeights);

      const city = cityAt(trips, home, createdAt.getTime());
      const origin = generateNetworkOrigin(rng);
      const method = rng.bool(0.75) ? methods[0] : rng.pick(methods);
      const device =
        devices.length > 0 && !rng.bool(RATES.missingDevice) ? rng.pick(devices) : null;
      if (!method) continue;

      const amountPaise = drawAmount(rng, category.medianPaise, category.sigma, customer.segment);
      const failed = rng.bool(RATES.baseFailure);

      const primary: SeedTransaction = {
        id: ids.next(ID_SHAPES.transaction.prefix, ID_SHAPES.transaction.hex),
        customerId: customer.id,
        deviceId: device,
        paymentMethodId: method.id,
        amountPaise,
        currency: 'INR',
        status: failed ? 'FAILED' : settledStatus(rng),
        createdAt,
        ipHash: origin.ipHash,
        ipSubnet: origin.ipSubnet,
        geoCountry: city.country,
        geoCity: city.name,
        lat: city.lat,
        lon: city.lon,
        attemptNumber: 1,
        merchantCategory: category.key,
      };
      transactions.push(primary);

      if (failed && rng.bool(RATES.retryAfterFailure)) {
        transactions.push({
          ...primary,
          id: ids.next(ID_SHAPES.transaction.prefix, ID_SHAPES.transaction.hex),
          status: rng.bool(0.85) ? settledStatus(rng) : 'FAILED',
          createdAt: new Date(createdAt.getTime() + rng.int(1, 4) * MS_PER_MINUTE),
          attemptNumber: 2,
        });
      }
    }
  }

  transactions.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  return transactions;
}

function sampleTimestampForCustomer(
  rng: Rng,
  customer: SeedCustomer,
  anchor: Date,
  slots: TimeSlot[],
  cumulative: number[],
  total: number,
): Date {
  const earliest = Math.max(
    customer.createdAt.getTime(),
    anchor.getTime() - VOLUMES.days * MS_PER_DAY,
  );

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = sampleSlotMs(rng, slots, cumulative, total);
    if (candidate >= earliest) return new Date(candidate);
  }

  // A customer created part-way through the window still transacts; fall back to a
  // uniform time in whatever part of the window they existed for.
  return new Date(earliest + Math.floor(rng.next() * Math.max(1, anchor.getTime() - earliest)));
}

function settledStatus(rng: Rng): TransactionStatus {
  return rng.bool(0.97) ? 'CAPTURED' : 'AUTHORIZED';
}

export function drawAmount(rng: Rng, medianPaise: number, sigma: number, segment: string): bigint {
  const factor = SEGMENT_AMOUNT_FACTOR[segment] ?? 1;
  const raw = rng.logNormal(medianPaise * factor, sigma);
  // Payments land on whole rupees far more often than not.
  const rounded = BigInt(Math.max(10, Math.round(raw / 100))) * 100n;
  return rounded < MIN_AMOUNT_PAISE ? MIN_AMOUNT_PAISE : rounded;
}
