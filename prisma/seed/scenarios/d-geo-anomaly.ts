import type { Scenario, SeedTransaction } from '../types.ts';
import { MS_PER_DAY, MS_PER_MINUTE } from '../world.ts';
import { makeCustomer, makeDevice, makePaymentMethod, makeTransaction } from './factory.ts';

const SEPARATION_MINUTES = 45;
const HISTORY_COUNT = 9;
/** Not in the world's city table: an ordinary customer never appears here. */
const JAKARTA = { name: 'Jakarta', country: 'ID', lat: -6.2088, lon: 106.8456 };

/**
 * Scenario D — impossible travel.
 *
 * The same card is presented in Mumbai and then in Jakarta forty-five minutes later.
 * Roughly 4,900 km apart, the implied speed is about 6,500 km/h, which no passenger
 * itinerary explains. Two rows, no ambiguity.
 */
export const scenarioD: Scenario = {
  key: 'D',
  name: 'Impossible travel',
  expectation: 'The same card transacts in Mumbai and Jakarta 45 minutes apart',

  plant(world, context) {
    const { rng } = context;
    const firstAt = new Date(context.anchor.getTime() - 4 * MS_PER_DAY);

    const customer = makeCustomer(context, {
      city: 'Mumbai',
      segment: 'regular',
      tenureDays: 310,
      emailSuffix: 90_020,
    });

    const card = makePaymentMethod(context, {
      customerId: customer.id,
      type: 'CARD',
      createdAt: customer.createdAt,
    });

    const device = makeDevice(context, {
      firstSeenAt: new Date(context.anchor.getTime() - 300 * MS_PER_DAY),
      lastSeenAt: firstAt,
    });

    // Unremarkable Mumbai history, so the location break has a baseline to break from.
    const transactions: SeedTransaction[] = [];
    for (let index = 0; index < HISTORY_COUNT; index += 1) {
      transactions.push(
        makeTransaction(context, {
          customerId: customer.id,
          deviceId: device.id,
          paymentMethodId: card.id,
          amountPaise: BigInt(rng.int(4_000, 26_000)) * 100n,
          status: 'CAPTURED',
          createdAt: new Date(context.anchor.getTime() - (60 - index * 6) * MS_PER_DAY),
          city: 'Mumbai',
          merchantCategory: 'fashion',
        }),
      );
    }

    const home = makeTransaction(context, {
      customerId: customer.id,
      deviceId: device.id,
      paymentMethodId: card.id,
      amountPaise: 1_240_000n,
      status: 'CAPTURED',
      createdAt: firstAt,
      city: 'Mumbai',
      merchantCategory: 'fashion',
    });

    const abroad = makeTransaction(context, {
      customerId: customer.id,
      deviceId: null,
      paymentMethodId: card.id,
      amountPaise: 4_780_000n,
      status: 'CAPTURED',
      createdAt: new Date(firstAt.getTime() + SEPARATION_MINUTES * MS_PER_MINUTE),
      city: JAKARTA.name,
      merchantCategory: 'travel',
      coordinates: { country: JAKARTA.country, lat: JAKARTA.lat, lon: JAKARTA.lon },
    });

    transactions.push(home, abroad);

    world.customers.push(customer);
    world.devices.push(device);
    world.paymentMethods.push(card);
    world.transactions.push(...transactions);
    context.devicesByCustomer.set(customer.id, [device.id]);
    context.methodsByCustomer.set(customer.id, [card]);

    return {
      key: this.key,
      name: this.name,
      expectation: this.expectation,
      customerIds: [customer.id],
      deviceIds: [device.id],
      transactionIds: [home.id, abroad.id],
      disputeIds: [],
    };
  },
};
