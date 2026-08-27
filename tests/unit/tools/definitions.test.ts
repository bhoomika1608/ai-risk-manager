import { describe, expect, it } from 'vitest';
import {
  MAX_ALERT_ROWS,
  MAX_DEPTH,
  MAX_LIST_ROWS,
  MAX_SIGNAL_ROWS,
  MAX_SIMILAR_ROWS,
  MAX_TIMELINE_ROWS,
  TOOL_NAMES,
  toolDefinitions,
  toolSchemas,
} from '@/ai/tools/definitions';

/**
 * Tool argument validation (Phases.md Phase 7, acceptance: "no tool can be invoked with
 * an out-of-scope entity ID, an unbounded limit, or a raw filter string").
 *
 * These schemas are the only thing standing between a model's suggestion and a database
 * read, so they are tested as a boundary rather than as configuration.
 */

describe('tool definitions', () => {
  it('exposes exactly the eight read-only tools with JSON Schema input', () => {
    const definitions = toolDefinitions();
    expect(definitions).toHaveLength(8);
    expect(definitions.map((definition) => definition.name)).toEqual([...TOOL_NAMES]);

    for (const definition of definitions) {
      expect(definition.description.length).toBeGreaterThan(20);
      expect(definition.parameters).toMatchObject({ type: 'object' });
    }
  });

  it('caps every row limit; an unbounded limit is rejected', () => {
    expect(
      toolSchemas.list_transactions.safeParse({ customerId: 'cust_1', limit: 5 }).success,
    ).toBe(true);
    expect(
      toolSchemas.list_transactions.safeParse({ customerId: 'cust_1', limit: MAX_LIST_ROWS + 1 })
        .success,
    ).toBe(false);
    expect(
      toolSchemas.find_similar_transactions.safeParse({
        transactionId: 'txn_1',
        limit: MAX_SIMILAR_ROWS + 1,
      }).success,
    ).toBe(false);
    expect(
      toolSchemas.get_alerts.safeParse({ entityId: 'cust_1', limit: MAX_ALERT_ROWS + 1 }).success,
    ).toBe(false);
    expect(
      toolSchemas.get_timeline.safeParse({
        entityType: 'CUSTOMER',
        entityId: 'cust_1',
        limit: MAX_TIMELINE_ROWS + 1,
      }).success,
    ).toBe(false);
    expect(
      toolSchemas.get_signals.safeParse({ transactionId: 'txn_1', limit: MAX_SIGNAL_ROWS + 1 })
        .success,
    ).toBe(false);
  });

  it('caps graph traversal depth', () => {
    expect(
      toolSchemas.get_related_entities.safeParse({
        entityType: 'CUSTOMER',
        entityId: 'cust_1',
        depth: MAX_DEPTH,
      }).success,
    ).toBe(true);
    expect(
      toolSchemas.get_related_entities.safeParse({
        entityType: 'CUSTOMER',
        entityId: 'cust_1',
        depth: MAX_DEPTH + 1,
      }).success,
    ).toBe(false);
  });

  it('requires a scoping id rather than accepting an open listing', () => {
    expect(toolSchemas.list_transactions.safeParse({ limit: 10 }).success).toBe(false);
    expect(toolSchemas.get_signals.safeParse({}).success).toBe(false);
  });

  it('accepts no free-text filter on any tool', () => {
    // Every property is an enum, a bounded number, or an id — never a raw predicate the
    // model could smuggle a query into.
    for (const name of TOOL_NAMES) {
      const schema = toolDefinitions().find((definition) => definition.name === name);
      const properties = (schema?.parameters as { properties?: Record<string, unknown> })
        .properties;
      for (const key of Object.keys(properties ?? {})) {
        expect(key).not.toMatch(/where|filter|query|sql|raw|order/i);
      }
    }
  });

  it('rejects ids that are not plausible entity ids', () => {
    expect(toolSchemas.get_transaction.safeParse({ transactionId: '' }).success).toBe(false);
    expect(toolSchemas.get_transaction.safeParse({ transactionId: 'x'.repeat(200) }).success).toBe(
      false,
    );
  });
});
