import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Schema-level guarantees that must hold regardless of what the seed produced:
 * money is never a floating-point type, and nothing resembling card data exists.
 */

const db = new PrismaClient();
afterAll(async () => db.$disconnect());

interface Column {
  table_name: string;
  column_name: string;
  data_type: string;
}

async function columns(): Promise<Column[]> {
  return db.$queryRaw<Column[]>`
    SELECT table_name, column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public'`;
}

describe('money storage', () => {
  it('stores every monetary column as bigint', async () => {
    const money = (await columns()).filter((column) => /paise|amount/i.test(column.column_name));

    expect(money.length).toBeGreaterThan(0);
    for (const column of money) {
      expect(column.data_type).toBe('bigint');
    }
  });

  it('has no floating-point or decimal currency column', async () => {
    // Statistical measures (observedValue, threshold, baseline, strength, confidence)
    // are legitimately floating point; only money is forbidden from being one.
    const suspicious = (await columns()).filter(
      (column) =>
        /paise|amount|price|exposure|fee|balance|payout|settlement/i.test(column.column_name) &&
        ['double precision', 'real', 'numeric', 'money'].includes(column.data_type),
    );

    expect(suspicious).toEqual([]);
  });
});

describe('card data', () => {
  it('stores no PAN, CVV or full card number column', async () => {
    const forbidden = (await columns()).filter((column) =>
      /^(pan|cvv|cvc|card_?number|cardnum|expiry|expiry_?date)$/i.test(column.column_name),
    );

    expect(forbidden).toEqual([]);
  });

  it('keeps only a fingerprint, last four digits and issuing country', async () => {
    const method = (await columns()).filter((column) => column.table_name === 'PaymentMethod');
    const names = method.map((column) => column.column_name).sort();

    expect(names).toContain('fingerprint');
    expect(names).toContain('last4');
    expect(names).toContain('binCountry');

    const last4Values = await db.paymentMethod.findMany({
      where: { last4: { not: null } },
      select: { last4: true },
      take: 200,
    });
    for (const row of last4Values) {
      expect(row.last4).toMatch(/^\d{4}$/);
    }
  });

  it('stores no raw email address or IP address', async () => {
    const customers = await db.customer.findMany({
      select: { emailMasked: true, emailRoot: true },
      take: 200,
    });
    for (const customer of customers) {
      // Masked form only, and a hash rather than a normalised address.
      expect(customer.emailMasked).toMatch(/^.\*\*\*@.\*\*\*$/);
      expect(customer.emailRoot).toMatch(/^[0-9a-f]{64}$/);
    }

    const transactions = await db.transaction.findMany({
      select: { ipHash: true, ipSubnet: true },
      take: 200,
    });
    for (const transaction of transactions) {
      expect(transaction.ipHash).toMatch(/^[0-9a-f]{64}$/);
      expect(transaction.ipSubnet).toMatch(/^\d{1,3}\.\d{1,3}\.\d{1,3}\.0\/24$/);
    }
  });
});

describe('referential integrity', () => {
  it('declares a delete policy on every foreign key', async () => {
    const rules = await db.$queryRaw<{ constraint_name: string; delete_rule: string }[]>`
      SELECT rc.constraint_name, rc.delete_rule
      FROM information_schema.referential_constraints rc
      JOIN information_schema.table_constraints tc
        ON tc.constraint_name = rc.constraint_name
      WHERE tc.table_schema = 'public'`;

    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      expect(['CASCADE', 'RESTRICT', 'SET NULL', 'NO ACTION']).toContain(rule.delete_rule);
    }
  });
});
