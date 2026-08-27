import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { AiError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import {
  MAX_OUTPUT_TOKENS,
  TEMPERATURE,
  TIMEOUT_MS,
  type AiProvider,
  type CompletionRequest,
  type CompletionResult,
  type ConversationTurn,
  type ToolCall,
  type ToolTurnRequest,
  type ToolTurnResult,
} from '../provider';

/**
 * The Anthropic adapter.
 *
 * Translates the neutral shapes to Messages API content blocks and back. Nothing above
 * this file sees an `Anthropic.` type, which is what lets the copilot loop run unchanged
 * against either provider.
 */
export function anthropicProvider(apiKey: string): AiProvider {
  const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: 0 });

  return {
    name: 'anthropic',

    async complete(request: CompletionRequest, model: string): Promise<CompletionResult> {
      const startedAt = performance.now();
      const response = await withOneRetry(() =>
        client.messages.create({
          model,
          max_tokens: MAX_OUTPUT_TOKENS,
          temperature: TEMPERATURE,
          system: request.system,
          messages: [{ role: 'user', content: request.prompt }],
        }),
      );

      return {
        text: textOf(response.content),
        model,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        latencyMs: Math.round(performance.now() - startedAt),
      };
    },

    async completeWithTools(request: ToolTurnRequest, model: string): Promise<ToolTurnResult> {
      const startedAt = performance.now();
      const response = await withOneRetry(() =>
        client.messages.create({
          model,
          max_tokens: MAX_OUTPUT_TOKENS,
          temperature: TEMPERATURE,
          system: request.system,
          messages: request.messages.map(toMessageParam),
          tools: request.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            input_schema: tool.parameters as Anthropic.Tool.InputSchema,
          })),
        }),
      );

      const toolCalls: ToolCall[] = response.content
        .filter((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use')
        .map((block) => ({ id: block.id, name: block.name, input: block.input }));

      return {
        text: textOf(response.content),
        toolCalls,
        model,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        latencyMs: Math.round(performance.now() - startedAt),
      };
    },
  };
}

function textOf(content: Anthropic.ContentBlock[]): string {
  return content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
}

/**
 * An assistant turn is replayed with its tool calls intact, because the API correlates a
 * `tool_result` to the `tool_use` that asked for it. Dropping them would make the model
 * see results for calls it has no record of making.
 */
function toMessageParam(turn: ConversationTurn): Anthropic.MessageParam {
  if (turn.role === 'user') {
    return { role: 'user', content: turn.text };
  }

  if (turn.role === 'assistant') {
    const blocks: Anthropic.ContentBlockParam[] = [];
    if (turn.text.length > 0) blocks.push({ type: 'text', text: turn.text });
    for (const call of turn.toolCalls) {
      blocks.push({ type: 'tool_use', id: call.id, name: call.name, input: call.input });
    }
    return { role: 'assistant', content: blocks };
  }

  return {
    role: 'user',
    content: turn.results.map((result) => ({
      type: 'tool_result' as const,
      tool_use_id: result.id,
      content: result.content,
    })),
  };
}

/** Retries a timeout or a 5xx once. A 4xx is our mistake and will not fix itself. */
async function withOneRetry<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!isTransient(error)) throw wrap(error);
    logger.warn('ai provider call failed, retrying once', { reason: describe(error) });
    try {
      return await call();
    } catch (retryError) {
      throw wrap(retryError);
    }
  }
}

function isTransient(error: unknown): boolean {
  if (error instanceof Anthropic.APIError) {
    return error.status === undefined || error.status >= 500 || error.status === 429;
  }
  return error instanceof Error && /timeout|ECONNRESET|ETIMEDOUT|fetch failed/i.test(error.message);
}

function describe(error: unknown): string {
  if (error instanceof Anthropic.APIError) return `status ${error.status ?? 'none'}`;
  return error instanceof Error ? error.name : 'unknown';
}

function wrap(error: unknown): AiError {
  if (error instanceof AiError) return error;
  return new AiError(
    'AI_UNAVAILABLE',
    error instanceof Error ? error.message : 'Provider call failed',
    'AI analysis is unavailable right now.',
    { cause: error },
  );
}
