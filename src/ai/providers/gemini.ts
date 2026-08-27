import 'server-only';
import { AiError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import {
  GEMINI_MAX_OUTPUT_TOKENS,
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
 * The Gemini adapter, over the REST API.
 *
 * Written against `fetch` rather than the vendor SDK on purpose: the surface used here is
 * one endpoint and two response shapes, and a client dependency for that would be a large
 * amount of code to carry — and to keep out of the browser bundle — for no benefit.
 *
 * Two differences from Anthropic that this file exists to absorb:
 *
 *  - The system prompt is `systemInstruction`, not a top-level field on the message.
 *  - `responseMimeType: 'application/json'` is **not** sent, even though it would be the
 *    obvious way to force structured output. Support for it varies by model: gemini-3.6-flash
 *    accepts it, gemini-3.1-flash-lite returns 404 for the whole request. Sending it would
 *    make the choice of model name a minefield, where a perfectly valid model fails every
 *    call for a reason the error does not name. The prompts already ask for bare JSON and
 *    `parseModelJson` already unwraps a fenced or prefaced reply, so nothing is lost.
 *  - Tool calls are `functionCall` / `functionResponse` *parts* inside a turn, correlated
 *    by function name rather than by an id. The neutral shape carries an id anyway, so
 *    ids are minted here and matched back by name — see `toContents`.
 */

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: unknown; id?: string };
  functionResponse?: { name: string; response: { content: string } };
  /** Opaque reasoning state the thinking models expect replayed with the turn. */
  thoughtSignature?: string;
}

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: GeminiPart[] }; finishReason?: string }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  error?: { message?: string; status?: string; code?: number };
}

export function geminiProvider(apiKey: string): AiProvider {
  async function call(model: string, body: Record<string, unknown>): Promise<GeminiResponse> {
    return withOneRetry(async () => {
      const response = await fetch(`${ENDPOINT}/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

      const parsed = (await response.json().catch(() => ({}))) as GeminiResponse;

      if (!response.ok) {
        // The provider's message is carried for the log only; the caller renders the
        // typed public copy, never this (Rules.md §5).
        throw new HttpError(response.status, parsed.error?.message ?? `HTTP ${response.status}`);
      }
      return parsed;
    });
  }

  return {
    name: 'gemini',

    async complete(request: CompletionRequest, model: string): Promise<CompletionResult> {
      const startedAt = performance.now();
      const response = await call(model, {
        systemInstruction: { parts: [{ text: request.system }] },
        contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
        generationConfig: { temperature: TEMPERATURE, maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS },
      });

      return {
        text: textOf(response),
        model,
        ...usageOf(response),
        latencyMs: Math.round(performance.now() - startedAt),
      };
    },

    async completeWithTools(request: ToolTurnRequest, model: string): Promise<ToolTurnResult> {
      const startedAt = performance.now();
      const response = await call(model, {
        systemInstruction: { parts: [{ text: request.system }] },
        contents: toContents(request.messages),
        // Omitted entirely when there are none. The copilot's closing turn deliberately
        // offers no tools — it is asking for the answer — and an empty
        // `functionDeclarations` array is rejected rather than treated as "no tools".
        ...(request.tools.length > 0
          ? {
              tools: [
                {
                  functionDeclarations: request.tools.map((tool) => ({
                    name: tool.name,
                    description: tool.description,
                    parameters: stripUnsupported(tool.parameters),
                  })),
                },
              ],
            }
          : {}),
        generationConfig: { temperature: TEMPERATURE, maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const toolCalls: ToolCall[] = parts
        .filter((part): part is GeminiPart & { functionCall: { name: string; args?: unknown } } =>
          Boolean(part.functionCall),
        )
        .map((part, index) => ({
          // Gemini supplies an id on newer models; older ones correlate by name alone, so
          // a synthesised fallback keeps two calls to the same tool distinguishable in the
          // copilot's trace.
          id: part.functionCall.id ?? `${part.functionCall.name}-${index}`,
          name: part.functionCall.name,
          input: part.functionCall.args ?? {},
          // Carried back verbatim on the next turn. See `toContents`.
          ...(part.thoughtSignature ? { providerMetadata: part.thoughtSignature } : {}),
        }));

      return {
        text: textOf(response),
        toolCalls,
        model,
        ...usageOf(response),
        latencyMs: Math.round(performance.now() - startedAt),
      };
    },
  };
}

function textOf(response: GeminiResponse): string {
  return (response.candidates?.[0]?.content?.parts ?? [])
    .map((part) => part.text ?? '')
    .join('')
    .trim();
}

function usageOf(response: GeminiResponse): { inputTokens: number; outputTokens: number } {
  return {
    inputTokens: response.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
  };
}

/**
 * Tool results are replayed as `functionResponse` parts in a `user` turn, which is the
 * shape Gemini expects — it has no separate tool role.
 */
export function toContents(
  messages: ConversationTurn[],
): Array<{ role: string; parts: GeminiPart[] }> {
  return messages.map((turn) => {
    if (turn.role === 'user') {
      return { role: 'user', parts: [{ text: turn.text }] };
    }

    if (turn.role === 'assistant') {
      const parts: GeminiPart[] = [];
      if (turn.text.length > 0) parts.push({ text: turn.text });

      for (const toolCall of turn.toolCalls) {
        // The signature goes back exactly as it came. A thinking model that does not get
        // it back loses the reasoning that led to the call, mid-investigation.
        parts.push({
          functionCall: { name: toolCall.name, args: toolCall.input },
          ...(typeof toolCall.providerMetadata === 'string'
            ? { thoughtSignature: toolCall.providerMetadata }
            : {}),
        });
      }
      return { role: 'model', parts };
    }

    return {
      role: 'user',
      parts: turn.results.map((result) => ({
        functionResponse: { name: result.name, response: { content: result.content } },
      })),
    };
  });
}

/**
 * Gemini's function-declaration schema is a subset of JSON Schema and rejects several
 * keywords `z.toJSONSchema` emits — notably `$schema`, `additionalProperties` and the
 * `anyOf` a Zod `.refine()` can produce.
 *
 * Stripping them is safe because they are not the tools' real defence: every argument is
 * re-validated against the full Zod schema in `runTool` before a single row is read. The
 * declaration is a hint to the model; the parse is the boundary.
 */
export function stripUnsupported(schema: Record<string, unknown>): Record<string, unknown> {
  const DROP = new Set([
    '$schema',
    'additionalProperties',
    'default',
    'exclusiveMinimum',
    'exclusiveMaximum',
  ]);

  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (typeof value !== 'object' || value === null) return value;

    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (DROP.has(key)) continue;
      out[key] = walk(entry);
    }
    return out;
  };

  return walk(schema) as Record<string, unknown>;
}

/**
 * A parameter property (`constructor(readonly status: number)`) would be neater, but
 * Node's strip-only TypeScript mode rejects it — and the maintenance scripts, including
 * `pnpm ai:warm`, run this file through exactly that.
 */
class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** Retries a timeout, a 5xx or a rate limit once. A 4xx will not fix itself. */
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
  if (error instanceof HttpError) return error.status >= 500 || error.status === 429;
  return (
    error instanceof Error &&
    /timeout|abort|ECONNRESET|ETIMEDOUT|fetch failed/i.test(`${error.name} ${error.message}`)
  );
}

function describe(error: unknown): string {
  if (error instanceof HttpError) return `status ${error.status}`;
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
