import type { Scenario, SeedTransaction } from '../types.ts';
import { MS_PER_DAY, MS_PER_MINUTE } from '../world.ts';
import { makeCustomer, makeDevice, makePaymentMethod, makeTransaction } from './factory.ts';

const ATTEMPTS = 40;
const WINDOW_MINUTES = 12;
const FAILURE_SHARE = 0.7;
const CARD_COUNT = 8;
/** Card testing probes with trivial amounts — enough to authorise, small enough to ignore. */
const PROBE_AMOUNTS_PAISE = [100n, 200n, 300n, 500n] as const;

/**
 * Scenario A — card-testing burst.
 *
 * One freshly registered account cycles a handful of cards through tiny, near-identical
 * charges in a twelve-minute window, most of which decline. The tell is not any single
 * payment; it is the rate, the amount clustering and the decline ratio together.
 */
export const scenarioA: Scenario = {
  key: 'A',
  name: 'Card-testing burst',
  expectation:
    '40 near-identical low-value attempts on one device inside 12 minutes with roughly 70% declines',

  plant(world, context) {
    const { rng } = context;
    const burstStart = new Date(context.anchor.getTime() - 1.5 * MS_PER_DAY);

    const customer = makeCustomer(context, {
      city: 'Delhi',
      segment: 'new',
      tenureDays: 2,
      emailSuffix: 90_001,
    });

    const device = makeDevice(context, {
      firstSeenAt: new Date(burstStart.getTime() - 40 * MS_PER_MINUTE),
      lastSeenAt: new Date(burstStart.getTime() + WINDOW_MINUTES * MS_PER_MINUTE),
      type: 'desktop',
    });

    const cards = Array.from({ length: CARD_COUNT }, () =>
      makePaymentMethod(context, {
        customerId: customer.id,
        type: 'CARD',
        createdAt: customer.createdAt,
      }),
    );

    const transactions: SeedTransaction[] = [];
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      // Attempts are spread evenly across the window with a little jitter, the way a
      // scripted client behaves.
      const offsetMs = (attempt / ATTEMPTS) * WINDOW_MINUTES * MS_PER_MINUTE + rng.int(0, 4_000);
      const card = cards[attempt % cards.length];
      if (!card) continue;

      transactions.push(
        makeTransaction(context, {
          customerId: customer.id,
          deviceId: device.id,
          paymentMethodId: card.id,
          amountPaise: rng.pick(PROBE_AMOUNTS_PAISE),
          status: rng.bool(FAILURE_SHARE) ? 'FAILED' : 'CAPTURED',
          createdAt: new Date(burstStart.getTime() + offsetMs),
          city: 'Delhi',
          merchantCategory: 'digital_goods',
          attemptNumber: 1,
        }),
      );
    }

    world.customers.push(customer);
    world.devices.push(device);
    world.paymentMethods.push(...cards);
    world.transactions.push(...transactions);
    context.devicesByCustomer.set(customer.id, [device.id]);
    context.methodsByCustomer.set(customer.id, cards);

    return {
      key: this.key,
      name: this.name,
      expectation: this.expectation,
      customerIds: [customer.id],
      deviceIds: [device.id],
      transactionIds: transactions.map((transaction) => transaction.id),
      disputeIds: [],
    };
  },
};
