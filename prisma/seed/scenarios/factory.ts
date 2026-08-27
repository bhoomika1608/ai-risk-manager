import {
  cardFingerprint,
  generateEmail,
  generateNetworkOrigin,
  last4,
  originWithinSubnet,
} from '../identity.ts';
import type {
  PaymentMethodType,
  SeedContext,
  SeedCustomer,
  SeedDevice,
  SeedPaymentMethod,
  SeedTransaction,
  TransactionStatus,
} from '../types.ts';
import { BROWSERS, ID_SHAPES, cityByName } from '../world.ts';

/**
 * Construction helpers shared by the planted scenarios.
 *
 * Everything here produces records in exactly the same shape as ordinary generated
 * traffic — same identifier format, same field conventions, no marker of any kind.
 * A scenario record must be indistinguishable from a normal one (Rules.md §16.5).
 */

export function makeCustomer(
  context: SeedContext,
  options: { city: string; segment: string; tenureDays: number; emailSuffix: number },
): SeedCustomer {
  const { rng, ids } = context;
  const city = cityByName(options.city);
  const email = generateEmail(rng, options.emailSuffix);

  return {
    id: ids.next(ID_SHAPES.customer.prefix, ID_SHAPES.customer.hex),
    externalId: `rzp_cust_${rng.hex(10)}`,
    emailMasked: email.masked,
    emailRoot: email.rootHash,
    country: city.country,
    city: city.name,
    segment: options.segment,
    tenureDays: options.tenureDays,
    createdAt: new Date(context.anchor.getTime() - options.tenureDays * 86_400_000),
  };
}

export function makeDevice(
  context: SeedContext,
  options: { firstSeenAt: Date; lastSeenAt: Date; type?: string; id?: string },
): SeedDevice {
  const { rng, ids } = context;
  return {
    id: options.id
      ? ids.reserve(options.id)
      : ids.next(ID_SHAPES.device.prefix, ID_SHAPES.device.hex),
    fingerprint: `fp_${rng.hex(16)}`,
    type: options.type ?? 'mobile',
    os: options.type === 'desktop' ? 'Windows 11' : 'Android 14',
    browser: rng.pick(BROWSERS),
    firstSeenAt: options.firstSeenAt,
    lastSeenAt: options.lastSeenAt,
  };
}

export function makePaymentMethod(
  context: SeedContext,
  options: {
    customerId: string;
    type?: PaymentMethodType;
    binCountry?: string;
    issuer?: string;
    createdAt: Date;
  },
): SeedPaymentMethod {
  const { rng, ids } = context;
  const type = options.type ?? 'CARD';
  return {
    id: ids.next(ID_SHAPES.paymentMethod.prefix, ID_SHAPES.paymentMethod.hex),
    customerId: options.customerId,
    type,
    fingerprint: type === 'CARD' ? cardFingerprint(rng) : `${type.toLowerCase()}_${rng.hex(12)}`,
    last4: type === 'CARD' ? last4(rng) : null,
    binCountry: type === 'CARD' ? (options.binCountry ?? 'IN') : null,
    issuer: options.issuer ?? (type === 'CARD' ? 'HDFC Bank' : null),
    createdAt: options.createdAt,
  };
}

export interface TransactionOptions {
  customerId: string;
  deviceId: string | null;
  paymentMethodId: string;
  amountPaise: bigint;
  status: TransactionStatus;
  createdAt: Date;
  city: string;
  merchantCategory: string;
  attemptNumber?: number;
  subnet?: string;
  /** Overrides the city's coordinates for locations outside the world's city table. */
  coordinates?: { country: string; lat: number; lon: number };
}

export function makeTransaction(
  context: SeedContext,
  options: TransactionOptions,
): SeedTransaction {
  const { rng, ids } = context;
  const origin = options.subnet
    ? originWithinSubnet(rng, options.subnet)
    : generateNetworkOrigin(rng);

  const geo = options.coordinates
    ? {
        name: options.city,
        country: options.coordinates.country,
        lat: options.coordinates.lat,
        lon: options.coordinates.lon,
      }
    : cityByName(options.city);

  return {
    id: ids.next(ID_SHAPES.transaction.prefix, ID_SHAPES.transaction.hex),
    customerId: options.customerId,
    deviceId: options.deviceId,
    paymentMethodId: options.paymentMethodId,
    amountPaise: options.amountPaise,
    currency: 'INR',
    status: options.status,
    createdAt: options.createdAt,
    ipHash: origin.ipHash,
    ipSubnet: origin.ipSubnet,
    geoCountry: geo.country,
    geoCity: geo.name,
    lat: geo.lat,
    lon: geo.lon,
    attemptNumber: options.attemptNumber ?? 1,
    merchantCategory: options.merchantCategory,
  };
}
