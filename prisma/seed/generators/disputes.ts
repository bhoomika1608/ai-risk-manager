import type { Rng, IdFactory } from '../rng.ts';
import type { SeedDispute, SeedRefund, SeedTransaction } from '../types.ts';
import { DISPUTE_REASON_CODES, ID_SHAPES, MS_PER_DAY, RATES, REFUND_REASONS } from '../world.ts';

/**
 * Disputes and refunds against settled transactions.
 *
 * Disputes open well after the payment — that lag is exactly why chargeback risk has to
 * be predicted rather than observed, and it is what the chargeback rules exist to catch.
 */
export function generateDisputesAndRefunds(
  rng: Rng,
  ids: IdFactory,
  anchor: Date,
  transactions: SeedTransaction[],
): { disputes: SeedDispute[]; refunds: SeedRefund[] } {
  const disputes: SeedDispute[] = [];
  const refunds: SeedRefund[] = [];

  const DISPUTE_LAG_DAYS = { min: 15, max: 60 };
  const REFUND_LAG_DAYS = { min: 1, max: 21 };

  for (const transaction of transactions) {
    if (transaction.status !== 'CAPTURED') continue;

    const daysSince = Math.floor((anchor.getTime() - transaction.createdAt.getTime()) / MS_PER_DAY);

    // A payment made last week cannot have been disputed yet. Rolling the dice only on
    // transactions old enough to have matured keeps the realised rate on target instead
    // of silently discarding events that fall past the end of the window.
    if (daysSince >= DISPUTE_LAG_DAYS.min && rng.bool(RATES.dispute)) {
      const lag = rng.int(DISPUTE_LAG_DAYS.min, Math.min(DISPUTE_LAG_DAYS.max, daysSince));
      disputes.push({
        id: ids.next(ID_SHAPES.dispute.prefix, ID_SHAPES.dispute.hex),
        transactionId: transaction.id,
        reasonCode: rng.pick(DISPUTE_REASON_CODES),
        amountPaise: transaction.amountPaise,
        status: rng.weighted([
          ['OPEN', 40],
          ['UNDER_REVIEW', 25],
          ['LOST', 20],
          ['WON', 15],
        ] as const),
        openedAt: new Date(transaction.createdAt.getTime() + lag * MS_PER_DAY),
      });
      continue;
    }

    if (daysSince >= REFUND_LAG_DAYS.min && rng.bool(RATES.refund)) {
      const lag = rng.int(REFUND_LAG_DAYS.min, Math.min(REFUND_LAG_DAYS.max, daysSince));
      refunds.push({
        id: ids.next(ID_SHAPES.refund.prefix, ID_SHAPES.refund.hex),
        transactionId: transaction.id,
        amountPaise: transaction.amountPaise,
        reason: rng.pick(REFUND_REASONS),
        createdAt: new Date(transaction.createdAt.getTime() + lag * MS_PER_DAY),
      });
      transaction.status = 'REFUNDED';
    }
  }

  return { disputes, refunds };
}
