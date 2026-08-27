import { describe, expect, it } from 'vitest';
import { stripUnsupported, toContents } from '@/ai/providers/gemini';
import { toolDefinitions } from '@/ai/tools/definitions';
import type { ConversationTurn } from '@/ai/provider';

/**
 * The Gemini translation layer.
 *
 * This is the only part of the provider swap that can be wrong in a way the type system
 * cannot catch: the neutral shapes have to become the exact wire format Gemini expects,
 * and a mistake here shows up as a model that silently ignores its tools rather than as a
 * crash. Nothing here calls the network.
 */

describe('conversation translation', () => {
  it('maps an assistant turn to the model role and keeps its tool calls', () => {
    const messages: ConversationTurn[] = [
      { role: 'user', text: 'Is this part of a larger pattern?' },
      {
        role: 'assistant',
        text: '',
        toolCalls: [{ id: 'call_a', name: 'get_alerts', input: { limit: 5 } }],
      },
      { role: 'tool', results: [{ id: 'call_a', name: 'get_alerts', content: '3 alerts' }] },
    ];

    const contents = toContents(messages);

    expect(contents[0]).toEqual({
      role: 'user',
      parts: [{ text: 'Is this part of a larger pattern?' }],
    });

    // Gemini names the assistant role "model", and carries calls as parts of that turn.
    expect(contents[1]?.role).toBe('model');
    expect(contents[1]?.parts).toEqual([
      { functionCall: { name: 'get_alerts', args: { limit: 5 } } },
    ]);

    // It has no tool role: results come back as a user turn of functionResponse parts,
    // correlated by function name.
    expect(contents[2]?.role).toBe('user');
    expect(contents[2]?.parts).toEqual([
      { functionResponse: { name: 'get_alerts', response: { content: '3 alerts' } } },
    ]);
  });

  it('keeps prose alongside tool calls in the same assistant turn', () => {
    const contents = toContents([
      {
        role: 'assistant',
        text: 'Checking the device first.',
        toolCalls: [{ id: 'c1', name: 'get_transaction', input: { transactionId: 'txn_1' } }],
      },
    ]);

    expect(contents[0]?.parts).toHaveLength(2);
    expect(contents[0]?.parts[0]).toEqual({ text: 'Checking the device first.' });
  });

  it('emits no empty text part when the model only called a tool', () => {
    const contents = toContents([
      { role: 'assistant', text: '', toolCalls: [{ id: 'c1', name: 'get_alerts', input: {} }] },
    ]);

    // An empty part is rejected by the API, so the absence matters.
    expect(contents[0]?.parts.every((part) => part.text !== '')).toBe(true);
    expect(contents[0]?.parts).toHaveLength(1);
  });

  it('replays several results from one turn together', () => {
    const contents = toContents([
      {
        role: 'tool',
        results: [
          { id: 'c1', name: 'get_alerts', content: 'a' },
          { id: 'c2', name: 'get_signals', content: 'b' },
        ],
      },
    ]);

    expect(contents[0]?.parts).toHaveLength(2);
  });
});

describe('tool schema translation', () => {
  it('strips the JSON Schema keywords Gemini rejects', () => {
    const stripped = stripUnsupported({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      additionalProperties: false,
      properties: {
        limit: { type: 'integer', default: 20, exclusiveMinimum: 0 },
        nested: {
          type: 'object',
          additionalProperties: false,
          properties: { a: { type: 'string' } },
        },
      },
      required: ['limit'],
    });

    expect(stripped).not.toHaveProperty('$schema');
    expect(stripped).not.toHaveProperty('additionalProperties');
    // Stripping is recursive: a nested object would otherwise still carry them.
    const nested = (stripped.properties as Record<string, Record<string, unknown>>).nested;
    expect(nested).not.toHaveProperty('additionalProperties');

    // What the model actually needs is untouched.
    expect(stripped.type).toBe('object');
    expect(stripped.required).toEqual(['limit']);
    expect((stripped.properties as Record<string, Record<string, unknown>>).limit?.type).toBe(
      'integer',
    );
  });

  it('leaves every real tool declaration usable after stripping', () => {
    for (const tool of toolDefinitions()) {
      const stripped = stripUnsupported(tool.parameters);

      expect({ tool: tool.name, type: stripped.type }).toEqual({
        tool: tool.name,
        type: 'object',
      });
      // A declaration with no properties tells the model nothing about how to call it.
      expect(Object.keys((stripped.properties ?? {}) as object).length).toBeGreaterThan(0);

      const serialised = JSON.stringify(stripped);
      expect({ tool: tool.name, leaks: /\$schema|additionalProperties/.test(serialised) }).toEqual({
        tool: tool.name,
        leaks: false,
      });
    }
  });

  it('does not weaken the boundary — arguments are still re-parsed by Zod', async () => {
    // Stripping is safe precisely because the declaration is a hint, not the gate.
    const { toolSchemas } = await import('@/ai/tools/definitions');
    expect(
      toolSchemas.list_transactions.safeParse({ customerId: 'c1', limit: 100_000 }).success,
    ).toBe(false);
    expect(toolSchemas.get_transaction.safeParse({ transactionId: '' }).success).toBe(false);
  });
});
