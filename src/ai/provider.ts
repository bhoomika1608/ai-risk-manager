import 'server-only';

/**
 * The provider-neutral shapes every AI call is expressed in (Architecture.md §8).
 *
 * These exist so nothing above `client.ts` knows which vendor is answering. Before this,
 * the copilot's tool loop was written against Anthropic's `tool_use` / `tool_result`
 * content blocks, which meant switching provider would have meant rewriting the loop and
 * its tests rather than adding an adapter.
 *
 * The shapes are deliberately the small intersection of what the providers offer — a text
 * turn, a tool call, a tool result — because anything vendor-specific leaking through here
 * is the thing that made the loop hard to move in the first place.
 */

export type ModelTier = 'SYNTHESIS' | 'COPILOT';

/** A tool the model may call. `parameters` is JSON Schema, from the Zod definitions. */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** One call the model asked for. `id` correlates the result back to the request. */
export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
  /**
   * Opaque state the provider needs handed back on the next turn, carried through the
   * loop untouched.
   *
   * Gemini's thinking models attach a `thoughtSignature` to a tool call and expect it
   * replayed with the assistant turn; dropping it costs the model its reasoning context
   * mid-investigation. Keeping it opaque means the copilot never learns what it is, which
   * is the whole point of this file.
   */
  providerMetadata?: unknown;
}

/** What one tool returned, as the model will read it back. */
export interface ToolResult {
  id: string;
  name: string;
  content: string;
}

/**
 * One turn of the conversation.
 *
 * An assistant turn carries whatever the model produced — prose, tool calls, or both. A
 * tool turn carries the results of the calls in the assistant turn before it.
 */
export type ConversationTurn =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string; toolCalls: ToolCall[] }
  | { role: 'tool'; results: ToolResult[] };

export interface CompletionRequest {
  tier: ModelTier;
  system: string;
  prompt: string;
}

export interface CompletionResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

export interface ToolTurnRequest {
  tier: ModelTier;
  system: string;
  messages: ConversationTurn[];
  tools: ToolDefinition[];
}

export interface ToolTurnResult {
  text: string;
  toolCalls: ToolCall[];
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

/**
 * What a provider adapter must implement. Two methods, because those are the only two
 * shapes of call the product makes: one-shot generation, and one turn of a tool loop.
 */
export interface AiProvider {
  readonly name: 'anthropic' | 'gemini';
  complete(request: CompletionRequest, model: string): Promise<CompletionResult>;
  completeWithTools(request: ToolTurnRequest, model: string): Promise<ToolTurnResult>;
}

/** Shared generation settings. Low temperature because this is analysis, not composition. */
export const TEMPERATURE = 0.2;
export const TIMEOUT_MS = 60_000;

/**
 * Output budgets, per provider.
 *
 * Gemini's budget is larger because its thinking models spend output tokens on reasoning
 * before emitting a single character of the answer — measured at 100–400 on trivial
 * prompts. A budget sized for the answer alone truncates the answer, which surfaces as a
 * schema failure rather than as anything that points at the cause.
 */
export const MAX_OUTPUT_TOKENS = 1_500;
export const GEMINI_MAX_OUTPUT_TOKENS = 4_000;
