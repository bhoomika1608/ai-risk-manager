import type { Scenario, SeedTransaction } from '../types.ts';
import { MS_PER_DAY, MS_PER_HOUR } from '../world.ts';
import { categoryByKey } from '../world.ts';
import { makeTransaction } from './factory.ts';

const CATEGORY = 'travel';
const WINDOW_HOURS = 6;
const SURGE_TRANSACTIONS = 150;
/**
 * Drawn slightly above the target because the window still contains ordinary traffic
 * failing at the portfolio rate; the blended in-window rate is what steps to ~22%.
 */
const SURGE_FAILURE_RATE = 0.24;

/**
 * Scenario E — payment failure surge in one merchant category.
 *
 * Over six hours the travel category's decline rate steps from the portfolio's ~4% to
 * about 22%. Operationally this is usually an acquirer or issuer problem rather than
 * fraud, which is exactly why it needs surfacing to a different team than a fraud ring.
 *
 * The surge is spread across existing customers, because a platform-level failure is not
 * one customer's problem.
 */
export const scenarioE: Scenario = {
  key: 'E',
  name: 'Payment failure surge',
  expectation: 'Travel-category failure rate steps from ~4% to ~22% across a six-hour window',

  plant(world, context) {
    const { rng } = context;
    const windowEnd = new Date(context.anchor.getTime() - 3 * MS_PER_DAY);
    const windowStart = new Date(windowEnd.getTime() - WINDOW_HOURS * MS_PER_HOUR);
    const category = categoryByKey(CATEGORY);

    // Only customers that already existed before the window can be caught by it.
    const eligible = world.customers.filter(
      (customer) => customer.createdAt.getTime() < windowStart.getTime(),
    );
    if (eligible.length === 0) {
      throw new Error('Scenario E found no customers old enough for the surge window');
    }

    const transactions: SeedTransaction[] = [];
    for (let index = 0; index < SURGE_TRANSACTIONS; index += 1) {
      const customer = rng.pick(eligible);
      const methods = context.methodsByCustomer.get(customer.id) ?? [];
      const method = methods[0];
      if (!method) continue;

      const devices = context.devicesByCustomer.get(customer.id) ?? [];
      const amount =
        BigInt(Math.round(rng.logNormal(category.medianPaise, category.sigma) / 100)) * 100n;

      transactions.push(
        makeTransaction(context, {
          customerId: customer.id,
          deviceId: devices[0] ?? null,
          paymentMethodId: method.id,
          amountPaise: amount > 0n ? amount : 100_000n,
          status: rng.bool(SURGE_FAILURE_RATE) ? 'FAILED' : 'CAPTURED',
          createdAt: new Date(
            windowStart.getTime() + Math.floor(rng.next() * WINDOW_HOURS * MS_PER_HOUR),
          ),
          city: customer.city,
          merchantCategory: CATEGORY,
        }),
      );
    }

    world.transactions.push(...transactions);

    return {
      key: this.key,
      name: this.name,
      expectation: this.expectation,
      customerIds: [],
      deviceIds: [],
      transactionIds: transactions.map((transaction) => transaction.id),
      disputeIds: [],
    };
  },
};
