import type { Scenario, SeedTransaction } from '../types.ts';
import { MS_PER_DAY, MS_PER_HOUR } from '../world.ts';
import { makeCustomer, makeDevice, makePaymentMethod, makeTransaction } from './factory.ts';

const HISTORY_COUNT = 8;
const SPIKE_PAISE = 28_450_000n; // ₹2,84,500
const SPIKE_MULTIPLE = 4.2;

/**
 * Scenario B — established customer returns on an unknown device for an unusual amount.
 *
 * The account has a settled spending pattern, goes quiet for three weeks, then makes a
 * payment 4.2× its own recent average from a device seen for the first time. Either
 * signal alone is weak; together they are the classic account-takeover shape.
 */
export const scenarioB: Scenario = {
  key: 'B',
  name: 'New device, high-value payment',
  expectation:
    'A dormant-then-returning customer pays 4.2x their 30-day mean from a device first seen minutes earlier',

  plant(world, context) {
    const { rng } = context;
    const spikeAt = new Date(context.anchor.getTime() - 2 * MS_PER_DAY);

    const customer = makeCustomer(context, {
      city: 'Bengaluru',
      segment: 'regular',
      tenureDays: 420,
      emailSuffix: 90_002,
    });

    const usualCard = makePaymentMethod(context, {
      customerId: customer.id,
      type: 'CARD',
      createdAt: customer.createdAt,
    });

    const knownDevice = makeDevice(context, {
      firstSeenAt: new Date(context.anchor.getTime() - 400 * MS_PER_DAY),
      lastSeenAt: new Date(context.anchor.getTime() - 22 * MS_PER_DAY),
    });

    // The device that carries the spike has no history at all.
    const newDevice = makeDevice(context, {
      firstSeenAt: new Date(spikeAt.getTime() - 6 * MS_PER_HOUR),
      lastSeenAt: spikeAt,
    });

    // Regular history, tightly grouped so the spike is a genuine outlier rather than
    // the top of a noisy distribution. The mean is pinned to the target multiple.
    const meanPaise = Number(SPIKE_PAISE) / SPIKE_MULTIPLE;
    const transactions: SeedTransaction[] = [];

    for (let index = 0; index < HISTORY_COUNT; index += 1) {
      const daysAgo = 30 - index * (8 / HISTORY_COUNT);
      const amount = BigInt(Math.round((meanPaise * (1 + rng.float(-0.1, 0.1))) / 100)) * 100n;
      transactions.push(
        makeTransaction(context, {
          customerId: customer.id,
          deviceId: knownDevice.id,
          paymentMethodId: usualCard.id,
          amountPaise: amount,
          status: 'CAPTURED',
          createdAt: new Date(context.anchor.getTime() - daysAgo * MS_PER_DAY),
          city: 'Bengaluru',
          merchantCategory: 'electronics',
        }),
      );
    }

    const spike = makeTransaction(context, {
      customerId: customer.id,
      deviceId: newDevice.id,
      paymentMethodId: usualCard.id,
      amountPaise: SPIKE_PAISE,
      status: 'CAPTURED',
      createdAt: spikeAt,
      city: 'Bengaluru',
      merchantCategory: 'electronics',
    });
    transactions.push(spike);

    world.customers.push(customer);
    world.devices.push(knownDevice, newDevice);
    world.paymentMethods.push(usualCard);
    world.transactions.push(...transactions);
    context.devicesByCustomer.set(customer.id, [knownDevice.id]);
    context.methodsByCustomer.set(customer.id, [usualCard]);

    return {
      key: this.key,
      name: this.name,
      expectation: this.expectation,
      customerIds: [customer.id],
      deviceIds: [newDevice.id, knownDevice.id],
      transactionIds: [spike.id],
      disputeIds: [],
    };
  },
};
