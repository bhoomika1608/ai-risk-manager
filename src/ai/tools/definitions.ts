import { z } from 'zod';
import type { ToolDefinition } from '../provider';

/**
 * The copilot's tools (Architecture.md §8).
 *
 * Every one is read-only, takes typed parameters only, and caps its rows. There is
 * deliberately no tool that accepts SQL, a free-form filter, an ordering expression or an
 * unbounded limit: the model chooses *which* question to ask, never how the query is
 * built (Rules.md §7.7).
 *
 * Adding a tool here is adding a capability to a language model. The bar is that its
 * worst-case call is still safe.
 */

export const MAX_LIST_ROWS = 100;
export const MAX_SIMILAR_ROWS = 50;
export const MAX_ALERT_ROWS = 50;
export const MAX_TIMELINE_ROWS = 80;
export const MAX_SIGNAL_ROWS = 60;
export const MAX_DEPTH = 2;

const entityId = z
  .string()
  .min(3)
  .max(128)
  .regex(/^[a-z0-9_:.-]+$/i, 'Not an identifier');
const isoDate = z.string().datetime().optional();

export const ENTITY_TYPES = ['TRANSACTION', 'CUSTOMER', 'DEVICE'] as const;
export const TRANSACTION_STATUSES = [
  'CREATED',
  'AUTHORIZED',
  'CAPTURED',
  'FAILED',
  'REFUNDED',
] as const;
export const ALERT_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export const SIMILARITY_DIMENSIONS = ['amount', 'device', 'geo', 'timing'] as const;

export const toolSchemas = {
  get_transaction: z.object({ transactionId: entityId }),

  get_customer_profile: z.object({ customerId: entityId }),

  list_transactions: z
    .object({
      customerId: entityId.optional(),
      deviceId: entityId.optional(),
      from: isoDate,
      to: isoDate,
      minAmountPaise: z.number().int().min(0).max(1_000_000_000).optional(),
      status: z.enum(TRANSACTION_STATUSES).optional(),
      limit: z.number().int().min(1).max(MAX_LIST_ROWS).default(25),
    })
    // An unscoped listing would let one call walk the whole book.
    .refine((value) => Boolean(value.customerId ?? value.deviceId), {
      message: 'Provide a customerId or a deviceId to scope the query',
    }),

  get_signals: z
    .object({
      transactionId: entityId.optional(),
      customerId: entityId.optional(),
      ruleId: z.string().min(2).max(64).optional(),
      limit: z.number().int().min(1).max(MAX_SIGNAL_ROWS).default(25),
    })
    .refine((value) => Boolean(value.transactionId ?? value.customerId), {
      message: 'Provide a transactionId or a customerId',
    }),

  get_related_entities: z.object({
    entityType: z.enum(ENTITY_TYPES),
    entityId,
    depth: z.number().int().min(1).max(MAX_DEPTH).default(MAX_DEPTH),
  }),

  find_similar_transactions: z.object({
    transactionId: entityId,
    by: z.array(z.enum(SIMILARITY_DIMENSIONS)).min(1).max(4),
    limit: z.number().int().min(1).max(MAX_SIMILAR_ROWS).default(20),
  }),

  get_timeline: z.object({
    entityType: z.enum(ENTITY_TYPES),
    entityId,
    from: isoDate,
    to: isoDate,
    limit: z.number().int().min(1).max(MAX_TIMELINE_ROWS).default(40),
  }),

  get_alerts: z.object({
    entityId: entityId.optional(),
    severity: z.enum(ALERT_SEVERITIES).optional(),
    status: z.enum(['OPEN', 'ACKNOWLEDGED', 'DISMISSED', 'ESCALATED']).optional(),
    limit: z.number().int().min(1).max(MAX_ALERT_ROWS).default(20),
  }),
} as const;

export type ToolName = keyof typeof toolSchemas;

export const TOOL_NAMES = Object.keys(toolSchemas) as ToolName[];

export function isToolName(value: string): value is ToolName {
  return TOOL_NAMES.includes(value as ToolName);
}

/** Provider-facing descriptions. Kept terse: the model needs the shape, not an essay. */
export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  get_transaction: 'Fetch one payment with its score, band and the signals that fired on it.',
  get_customer_profile:
    'Fetch a customer with lifetime totals, dispute and failure counts, known devices and locations.',
  list_transactions:
    'List a customer or device’s payments. Must be scoped by customerId or deviceId.',
  get_signals: 'Fetch the risk signals recorded for a transaction or a customer.',
  get_related_entities:
    'Find accounts linked to an entity within two hops, with the type of each link named.',
  find_similar_transactions:
    'Find payments resembling a given one by device, location, amount band or timing, each with the reason.',
  get_timeline: 'Fetch the ordered history of events for a transaction, customer or device.',
  get_alerts: 'List alerts, optionally filtered by entity, severity or status.',
};

/**
 * Provider-neutral tool definitions, derived from the same Zod schemas the handlers
 * validate against — so what the model is told a tool accepts and what the tool actually
 * accepts cannot drift apart.
 *
 * The JSON Schema here is a *hint*. The boundary is `runTool`, which re-parses every
 * argument against the full Zod schema before a single row is read.
 */
export function toolDefinitions(): ToolDefinition[] {
  return TOOL_NAMES.map((name) => ({
    name,
    description: TOOL_DESCRIPTIONS[name],
    parameters: z.toJSONSchema(toolSchemas[name], { io: 'input' }) as Record<string, unknown>,
  }));
}
