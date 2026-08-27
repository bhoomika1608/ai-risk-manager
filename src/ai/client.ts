import 'server-only';
import { env } from '@/lib/env';
import { AiError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { anthropicProvider } from './providers/anthropic';
import { geminiProvider } from './providers/gemini';
import type {
  AiProvider,
  CompletionRequest,
  CompletionResult,
  ModelTier,
  ToolTurnRequest,
  ToolTurnResult,
} from './provider';

/**
 * The one module that talks to a model provider (Rules.md §7.1, §7.13, §7.15).
 *
 * Which provider is a configuration choice, not an architectural one: everything that
 * makes this product's AI trustworthy — schema validation, grounding against retrieved
 * records, provenance, the refusal to render what cannot be verified — lives above this
 * file and is identical either way. Swapping vendors changes latency and cost, not a
 * single guarantee.
 *
 * Model and budget come from the environment, temperature is low because this is analysis
 * rather than composition, and every call is measured so a generation's cost and latency
 * are recorded with it.
 */

export type { ModelTier, CompletionRequest, CompletionResult, ToolTurnRequest, ToolTurnResult };

let provider: AiProvider | null = null;

function getProvider(): AiProvider {
  if (!isAiEnabled()) {
    throw new AiError(
      'AI_UNAVAILABLE',
      'AI is disabled or no API key is configured',
      'AI analysis is switched off for this deployment.',
    );
  }

  provider ??=
    env.AI_PROVIDER === 'gemini'
      ? geminiProvider(env.GEMINI_API_KEY ?? '')
      : anthropicProvider(env.ANTHROPIC_API_KEY ?? '');

  return provider;
}

/** The key that matters depends on the provider; neither is required when AI is off. */
export function isAiEnabled(): boolean {
  if (!env.AI_ENABLED) return false;
  return env.AI_PROVIDER === 'gemini'
    ? Boolean(env.GEMINI_API_KEY)
    : Boolean(env.ANTHROPIC_API_KEY);
}

export function providerName(): string {
  return env.AI_PROVIDER;
}

export function modelFor(tier: ModelTier): string {
  return tier === 'SYNTHESIS' ? env.AI_MODEL_SYNTHESIS : env.AI_MODEL_COPILOT;
}

export async function complete(request: CompletionRequest): Promise<CompletionResult> {
  const model = modelFor(request.tier);
  const startedAt = performance.now();

  try {
    const result = await getProvider().complete(request, model);

    // Token counts and latency only — never the prompt or the output (Rules.md §9).
    logger.info('ai generation completed', {
      provider: env.AI_PROVIDER,
      model,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      latencyMs: result.latencyMs,
    });

    return result;
  } catch (error) {
    throw report(error, 'ai provider call failed', model, startedAt);
  }
}

/**
 * One turn of a tool-using conversation.
 *
 * The loop that drives this lives in `copilot.ts`; this exchanges one request for one
 * response so the client stays the single place that talks to a provider. Both sides of
 * the exchange are provider-neutral shapes, which is what lets the loop run unchanged
 * against either vendor.
 */
export async function completeWithTools(request: ToolTurnRequest): Promise<ToolTurnResult> {
  const model = modelFor(request.tier);
  const startedAt = performance.now();

  try {
    return await getProvider().completeWithTools(request, model);
  } catch (error) {
    throw report(error, 'ai tool turn failed', model, startedAt);
  }
}

function report(error: unknown, message: string, model: string, startedAt: number): AiError {
  if (error instanceof AiError) return error;

  logger.error(message, {
    provider: env.AI_PROVIDER,
    model,
    latencyMs: Math.round(performance.now() - startedAt),
    error,
  });

  return new AiError(
    'AI_UNAVAILABLE',
    error instanceof Error ? error.message : 'Provider call failed',
    'AI analysis is unavailable right now.',
    { cause: error },
  );
}

/** Resets the memoised provider. Tests only; nothing in the app changes provider at runtime. */
export function resetProviderForTests(): void {
  provider = null;
}
