import { cardFingerprint, last4 } from '../identity.ts';
import type { Rng, IdFactory } from '../rng.ts';
import type { SeedCustomer, SeedPaymentMethod, PaymentMethodType } from '../types.ts';
import {
  BIN_COUNTRY_MIX,
  CARD_ISSUERS,
  ID_SHAPES,
  MS_PER_DAY,
  NETBANKING_ISSUERS,
  PAYMENT_METHOD_MIX,
  WALLET_ISSUERS,
} from '../world.ts';

/**
 * Payment instruments. Only card-like methods carry a last4 and an issuing country;
 * nothing here resembles a PAN, and the fingerprint is a token, not a derivation of one.
 */
export function generatePaymentMethods(
  rng: Rng,
  ids: IdFactory,
  customers: SeedCustomer[],
): { paymentMethods: SeedPaymentMethod[]; methodsByCustomer: Map<string, SeedPaymentMethod[]> } {
  const typeWeights = PAYMENT_METHOD_MIX.map((entry) => [entry[0], entry[1]] as const);
  const binWeights = BIN_COUNTRY_MIX.map((entry) => [entry[0], entry[1]] as const);

  const paymentMethods: SeedPaymentMethod[] = [];
  const methodsByCustomer = new Map<string, SeedPaymentMethod[]>();

  for (const customer of customers) {
    // Longer-tenured customers accumulate more instruments.
    const count = customer.tenureDays > 365 ? rng.int(2, 3) : rng.int(1, 2);
    const owned: SeedPaymentMethod[] = [];

    for (let index = 0; index < count; index += 1) {
      const type: PaymentMethodType = rng.weighted(typeWeights);
      const createdAt = new Date(
        customer.createdAt.getTime() + rng.int(0, Math.max(1, customer.tenureDays)) * MS_PER_DAY,
      );

      owned.push({
        id: ids.next(ID_SHAPES.paymentMethod.prefix, ID_SHAPES.paymentMethod.hex),
        customerId: customer.id,
        type,
        fingerprint:
          type === 'CARD' ? cardFingerprint(rng) : `${type.toLowerCase()}_${rng.hex(12)}`,
        last4: type === 'CARD' ? last4(rng) : null,
        binCountry: type === 'CARD' ? rng.weighted(binWeights) : null,
        issuer: issuerFor(rng, type),
        createdAt,
      });
    }

    methodsByCustomer.set(customer.id, owned);
    paymentMethods.push(...owned);
  }

  return { paymentMethods, methodsByCustomer };
}

function issuerFor(rng: Rng, type: PaymentMethodType): string | null {
  switch (type) {
    case 'CARD':
      return rng.pick(CARD_ISSUERS);
    case 'NETBANKING':
      return rng.pick(NETBANKING_ISSUERS);
    case 'WALLET':
      return rng.pick(WALLET_ISSUERS);
    case 'UPI':
      return null;
  }
}
