import type { Scenario, SeedDispute, SeedTransaction } from '../types.ts';
import { ID_SHAPES, MS_PER_DAY, MS_PER_HOUR } from '../world.ts';
import { makeCustomer, makeDevice, makePaymentMethod, makeTransaction } from './factory.ts';

const DISPUTE_COUNT = 7;
const SPAN_DAYS = 14;
/** The shared attributes that make these seven disputes one cluster rather than noise. */
const SHARED_BIN_COUNTRY = 'AE';
const SHARED_ISSUER = 'IndusInd Bank';
const SHARED_CITY = 'Hyderabad';

/**
 * Scenario F — chargeback cluster on one BIN range and geography.
 *
 * Seven disputes inside a fortnight, every one on a card issued by the same bank in the
 * same country and presented from the same city. Individually each is a routine
 * chargeback; together they are a compromised card batch being cashed out.
 */
export const scenarioF: Scenario = {
  key: 'F',
  name: 'Chargeback cluster',
  expectation:
    'Seven disputes within 14 days share an issuing bank, BIN country and originating city',

  plant(world, context) {
    const { rng, ids } = context;
    const clusterEnd = new Date(context.anchor.getTime() - 5 * MS_PER_DAY);

    const transactions: SeedTransaction[] = [];
    const disputes: SeedDispute[] = [];
    const customerIds: string[] = [];

    for (let index = 0; index < DISPUTE_COUNT; index += 1) {
      const customer = makeCustomer(context, {
        city: SHARED_CITY,
        segment: 'occasional',
        tenureDays: rng.int(40, 200),
        emailSuffix: 90_030 + index,
      });

      const card = makePaymentMethod(context, {
        customerId: customer.id,
        type: 'CARD',
        binCountry: SHARED_BIN_COUNTRY,
        issuer: SHARED_ISSUER,
        createdAt: customer.createdAt,
      });

      const device = makeDevice(context, {
        firstSeenAt: new Date(customer.createdAt.getTime() + 2 * MS_PER_HOUR),
        lastSeenAt: clusterEnd,
      });

      // The payment precedes the dispute by the usual chargeback lag.
      const paidAt = new Date(clusterEnd.getTime() - (32 + index * 2) * MS_PER_DAY);
      const transaction = makeTransaction(context, {
        customerId: customer.id,
        deviceId: device.id,
        paymentMethodId: card.id,
        amountPaise: BigInt(rng.int(18_000, 64_000)) * 100n,
        status: 'CAPTURED',
        createdAt: paidAt,
        city: SHARED_CITY,
        merchantCategory: 'electronics',
      });

      const openedAt = new Date(
        clusterEnd.getTime() - Math.round((index / (DISPUTE_COUNT - 1)) * SPAN_DAYS) * MS_PER_DAY,
      );

      disputes.push({
        id: ids.next(ID_SHAPES.dispute.prefix, ID_SHAPES.dispute.hex),
        transactionId: transaction.id,
        reasonCode: 'FRAUD_CARD_NOT_PRESENT',
        amountPaise: transaction.amountPaise,
        status: rng.weighted([
          ['OPEN', 50],
          ['UNDER_REVIEW', 30],
          ['LOST', 20],
        ] as const),
        openedAt,
      });

      world.customers.push(customer);
      world.devices.push(device);
      world.paymentMethods.push(card);
      context.devicesByCustomer.set(customer.id, [device.id]);
      context.methodsByCustomer.set(customer.id, [card]);

      transactions.push(transaction);
      customerIds.push(customer.id);
    }

    world.transactions.push(...transactions);
    world.disputes.push(...disputes);

    return {
      key: this.key,
      name: this.name,
      expectation: this.expectation,
      customerIds,
      deviceIds: [],
      transactionIds: transactions.map((transaction) => transaction.id),
      disputeIds: disputes.map((dispute) => dispute.id),
    };
  },
};
