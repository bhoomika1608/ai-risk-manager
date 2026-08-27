import type { Scenario, SeedCustomer, SeedPaymentMethod, SeedTransaction } from '../types.ts';
import { MS_PER_DAY, MS_PER_HOUR } from '../world.ts';
import { makeCustomer, makeDevice, makePaymentMethod, makeTransaction } from './factory.ts';

const ACCOUNT_COUNT = 4;
const FORMATION_HOURS = 38;
const TRANSACTION_COUNT = 11;
const COMBINED_PAISE = 61_000_000n; // ₹6,10,000
const SHARED_SUBNET = '103.42.19.0/24';
/** Fixed so the demo and the acceptance tests can refer to this device by name. */
const SHARED_DEVICE_ID = 'dev_7f31';

/**
 * Scenario C — one operator behind four accounts.
 *
 * Four registrations with different emails and different cards, created inside 38 hours,
 * all transacting from a single device on one network. Every account looks ordinary in
 * isolation; only the shared device and subnet reveal them as one entity.
 */
export const scenarioC: Scenario = {
  key: 'C',
  name: 'Linked accounts behind a shared device',
  expectation:
    'Four separately registered customers share one device and /24 subnet, formed within 38 hours',

  plant(world, context) {
    const { rng } = context;
    const formationStart = new Date(context.anchor.getTime() - 6 * MS_PER_DAY);

    const device = makeDevice(context, {
      id: SHARED_DEVICE_ID,
      firstSeenAt: formationStart,
      lastSeenAt: new Date(context.anchor.getTime() - 1 * MS_PER_DAY),
      type: 'mobile',
    });

    const customers: SeedCustomer[] = [];
    const cards: SeedPaymentMethod[] = [];

    for (let index = 0; index < ACCOUNT_COUNT; index += 1) {
      const createdOffsetHours = (index / (ACCOUNT_COUNT - 1)) * FORMATION_HOURS;
      const createdAt = new Date(formationStart.getTime() + createdOffsetHours * MS_PER_HOUR);
      const tenureDays = (context.anchor.getTime() - createdAt.getTime()) / MS_PER_DAY;

      const customer = makeCustomer(context, {
        city: 'Mumbai',
        segment: 'new',
        tenureDays: Math.round(tenureDays),
        emailSuffix: 90_010 + index,
      });
      // makeCustomer derives createdAt from whole days; pin the exact formation instant
      // so the 38-hour window is precise.
      customer.createdAt = createdAt;
      customers.push(customer);

      cards.push(
        makePaymentMethod(context, {
          customerId: customer.id,
          type: 'CARD',
          createdAt,
        }),
      );
    }

    // Split the combined total across the transactions, keeping the sum exact.
    const shares = splitAmount(COMBINED_PAISE, TRANSACTION_COUNT, rng.fork('c-amounts'));
    const transactions: SeedTransaction[] = [];

    for (let index = 0; index < TRANSACTION_COUNT; index += 1) {
      const customer = customers[index % ACCOUNT_COUNT];
      const card = cards[index % ACCOUNT_COUNT];
      const amount = shares[index];
      if (!customer || !card || amount === undefined) continue;

      const createdAt = new Date(customer.createdAt.getTime() + (2 + index * 4) * MS_PER_HOUR);

      transactions.push(
        makeTransaction(context, {
          customerId: customer.id,
          deviceId: device.id,
          paymentMethodId: card.id,
          amountPaise: amount,
          status: 'CAPTURED',
          createdAt,
          city: 'Mumbai',
          merchantCategory: 'electronics',
          subnet: SHARED_SUBNET,
        }),
      );
    }

    world.customers.push(...customers);
    world.devices.push(device);
    world.paymentMethods.push(...cards);
    world.transactions.push(...transactions);
    customers.forEach((customer, index) => {
      context.devicesByCustomer.set(customer.id, [device.id]);
      const card = cards[index];
      context.methodsByCustomer.set(customer.id, card ? [card] : []);
    });

    return {
      key: this.key,
      name: this.name,
      expectation: this.expectation,
      customerIds: customers.map((customer) => customer.id),
      deviceIds: [device.id],
      transactionIds: transactions.map((transaction) => transaction.id),
      disputeIds: [],
    };
  },
};

/** Divides a total into uneven but plausible parts whose sum is exactly the total. */
function splitAmount(
  total: bigint,
  parts: number,
  rng: { float(min: number, max: number): number },
): bigint[] {
  const weights = Array.from({ length: parts }, () => rng.float(0.6, 1.6));
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);

  const amounts: bigint[] = [];
  let allocated = 0n;
  for (let index = 0; index < parts - 1; index += 1) {
    const share =
      BigInt(Math.round((Number(total) * ((weights[index] ?? 1) / weightTotal)) / 100)) * 100n;
    amounts.push(share);
    allocated += share;
  }
  amounts.push(total - allocated);
  return amounts;
}
