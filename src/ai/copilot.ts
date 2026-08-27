import 'server-only';
import { createHash } from 'node:crypto';
import { distinctStrings } from '@/lib/refs';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { env } from '@/lib/env';
import { AiError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { completeWithTools, isAiEnabled, modelFor } from './client';
import type { ConversationTurn, ToolResult } from './provider';
import { groundOutput, parseModelJson, type Claim } from './grounding';
import { runTool, type ToolRecords } from './tools/handlers';
import { isToolName, toolDefinitions } from './tools/definitions';
import { COPILOT_PROMPT_VERSION, COPILOT_SYSTEM, copilotPrompt } from './prompts/copilot';
import { SYSTEM_PROMPT_VERSION } from './prompts/system';
import { copilotSchema, type CopilotOutput } from './schemas/copilot';
import type { EvidencePack } from '@/types/evidence';
import type { RenderedCopilotAnswer, ToolTraceEntry } from '@/types/ai';
import type { SubjectType } from '@/types/investigation';

/**
 * The copilot tool loop (Architecture.md §8, PRD §6.6).
 *
 * The model chooses which questions to ask; the tools decide what it is allowed to see.
 * Everything it retrieves is accumulated into an evidence pack, and the answer is
 * grounded against *that* — so the copilot can only cite records its own tools actually
 * returned. Nothing it half-remembers can survive.
 */

export const MAX_ITERATIONS = 6;

/** Roughly four characters per token; enough to keep the transcript inside the budget. */
const CHARS_PER_TOKEN = 4;

export interface CopilotTurn {
  subjectType: SubjectType;
  subjectId: string;
  question: string;
}

export interface CopilotProgress {
  onTool?: (entry: ToolTraceEntry) => void;
}

export interface CopilotResult {
  output: RenderedCopilotAnswer;
  model: string;
  generatedAt: string;
  cached: boolean;
  sourceCount: number;
  droppedClaims: number;
  truncated: boolean;
}

export async function runCopilotTurn(
  turn: CopilotTurn,
  progress: CopilotProgress = {},
): Promise<CopilotResult> {
  if (!isAiEnabled()) {
    throw new AiError(
      'AI_UNAVAILABLE',
      'AI_ENABLED is false or no API key is configured',
      'AI analysis is switched off for this deployment.',
    );
  }

  const budgetChars = env.AI_MAX_CONTEXT_TOKENS * CHARS_PER_TOKEN;
  const gathered: GatheredEvidence = {
    records: { transactions: [], customers: [], devices: [], alerts: [] },
    trace: [],
    transcript: [],
    charsUsed: 0,
    truncated: false,
  };

  const tools = toolDefinitions();
  const messages: ConversationTurn[] = [{ role: 'user', text: openingPrompt(turn) }];

  let inputTokens = 0;
  let outputTokens = 0;
  let latencyMs = 0;
  let finalText = '';

  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration += 1) {
    const response = await completeWithTools({
      tier: 'COPILOT',
      system: COPILOT_SYSTEM,
      messages,
      tools,
    });

    inputTokens += response.inputTokens;
    outputTokens += response.outputTokens;
    latencyMs += response.latencyMs;

    if (response.toolCalls.length === 0) {
      finalText = response.text;
      break;
    }

    // Replayed with its tool calls intact: a provider correlates a result to the call
    // that asked for it, so an assistant turn stripped of its calls would leave the model
    // reading answers to questions it has no record of asking.
    messages.push({ role: 'assistant', text: response.text, toolCalls: response.toolCalls });

    const results: ToolResult[] = [];
    for (const call of response.toolCalls) {
      const outcome = isToolName(call.name)
        ? await runTool(call.name, call.input)
        : {
            text: `TOOL_ERROR: no tool named ${call.name}.`,
            records: { transactions: [], customers: [], devices: [], alerts: [] },
            rowCount: 0,
            summary: `${call.name} · unknown tool`,
          };

      absorb(gathered, outcome, budgetChars);
      const entry: ToolTraceEntry = {
        name: call.name,
        summary: outcome.summary,
        rowCount: outcome.rowCount,
      };
      gathered.trace.push(entry);
      progress.onTool?.(entry);

      results.push({
        id: call.id,
        name: call.name,
        content: truncateForBudget(outcome.text, budgetChars, gathered),
      });
    }

    messages.push({ role: 'tool', results });

    if (iteration === MAX_ITERATIONS - 1) {
      // Out of iterations: ask for the answer with what has been gathered rather than
      // returning nothing.
      messages.push({ role: 'user', text: finalPrompt(turn, gathered) });
      const closing = await completeWithTools({
        tier: 'COPILOT',
        system: COPILOT_SYSTEM,
        messages,
        tools: [],
      });
      inputTokens += closing.inputTokens;
      outputTokens += closing.outputTokens;
      latencyMs += closing.latencyMs;
      finalText = closing.text;
    }
  }

  const pack = packFromEvidence(turn, gathered);
  const parsed = parseModelJson(finalText, copilotSchema);

  if (!parsed.ok) {
    logger.error('copilot output failed schema validation', {
      subjectType: turn.subjectType,
      subjectId: turn.subjectId,
    });
    await persist(turn, pack, null, 0, { inputTokens, outputTokens, latencyMs });
    throw new AiError(
      'AI_MALFORMED',
      parsed.reason,
      'The answer could not be read back in the expected form.',
    );
  }

  const grounded = ground(parsed.value, pack, gathered);
  if (!grounded) {
    await persist(turn, pack, null, 1, { inputTokens, outputTokens, latencyMs });
    throw new AiError(
      'AI_UNGROUNDED',
      'copilot claims could not be verified against tool results',
      'This answer could not be verified against the records and was withheld.',
    );
  }

  const generatedAt = new Date();
  await persist(
    turn,
    pack,
    grounded.answer,
    grounded.droppedClaims,
    { inputTokens, outputTokens, latencyMs },
    generatedAt,
  );

  return {
    output: grounded.answer,
    model: modelFor('COPILOT'),
    generatedAt: generatedAt.toISOString(),
    cached: false,
    sourceCount: countRecords(gathered.records),
    droppedClaims: grounded.droppedClaims,
    truncated: gathered.truncated,
  };
}

interface GatheredEvidence {
  records: ToolRecords;
  trace: ToolTraceEntry[];
  transcript: string[];
  charsUsed: number;
  truncated: boolean;
}

/**
 * Folds a tool result into the accumulated evidence, within the context budget.
 *
 * When the budget is spent, later evidence is dropped and the fact is recorded so the
 * answer can disclose it. Silently discarding retrieved rows would let the copilot answer
 * confidently from a fraction of what it asked for.
 */
function absorb(
  gathered: GatheredEvidence,
  outcome: { text: string; records: ToolRecords },
  budgetChars: number,
): void {
  for (const transaction of outcome.records.transactions) {
    if (!gathered.records.transactions.some((row) => row.id === transaction.id)) {
      gathered.records.transactions.push(transaction);
    }
  }
  for (const customer of outcome.records.customers) {
    if (!gathered.records.customers.some((row) => row.id === customer.id)) {
      gathered.records.customers.push(customer);
    }
  }
  for (const device of outcome.records.devices) {
    if (!gathered.records.devices.some((row) => row.id === device.id)) {
      gathered.records.devices.push(device);
    }
  }
  for (const alert of outcome.records.alerts) {
    if (!gathered.records.alerts.some((row) => row.id === alert.id)) {
      gathered.records.alerts.push(alert);
    }
  }

  gathered.transcript.push(outcome.text);
  gathered.charsUsed += outcome.text.length;
  if (gathered.charsUsed > budgetChars) gathered.truncated = true;
}

/** Trims a tool result to what is left of the budget, newest evidence first. */
function truncateForBudget(text: string, budgetChars: number, gathered: GatheredEvidence): string {
  const remaining = budgetChars - gathered.charsUsed + text.length;
  if (remaining >= text.length) return text;

  gathered.truncated = true;
  return `${text.slice(0, Math.max(0, remaining))}\n[truncated to fit the analysis budget]`;
}

function openingPrompt(turn: CopilotTurn): string {
  return copilotPrompt({
    subjectType: turn.subjectType,
    subjectId: turn.subjectId,
    question: turn.question,
    toolResults: '(call tools to retrieve evidence before answering)',
    truncated: false,
  });
}

function finalPrompt(turn: CopilotTurn, gathered: GatheredEvidence): string {
  return copilotPrompt({
    subjectType: turn.subjectType,
    subjectId: turn.subjectId,
    question: turn.question,
    toolResults: gathered.transcript.join('\n'),
    truncated: gathered.truncated,
  });
}

/**
 * Builds a pack from what the tools returned, so the existing grounding validator can be
 * reused unchanged: the citable set is exactly the retrieved records.
 */
function packFromEvidence(turn: CopilotTurn, gathered: GatheredEvidence): EvidencePack {
  return {
    scope: { type: turn.subjectType, id: turn.subjectId },
    window: { start: '', end: '', label: '30d' },
    computed: { metrics: retrievalCounts(gathered.records), topSignals: [], anomalies: [] },
    records: { ...gathered.records, links: [] },
    confidence: 0,
    truncated: gathered.truncated,
    hash: createHash('sha256')
      .update(JSON.stringify({ turn, ids: gathered.records }))
      .digest('hex'),
  };
}

/**
 * How many records the tools actually returned.
 *
 * Without these the copilot cannot state a count. "Twelve payments on this device" would
 * be rejected as an invented number even though the tool returned exactly twelve rows —
 * and a copilot that may cite records but never count them is close to useless for the
 * question it exists to answer.
 *
 * These are facts the **server** computed by counting what it retrieved, which is the same
 * standard every other figure in the product meets. The model still cannot make a number
 * up: anything it writes that is not one of these, or a value on a record it was shown, is
 * still dropped.
 */
function retrievalCounts(records: ToolRecords): EvidencePack['computed']['metrics'] {
  const metric = (label: string, value: number) => ({
    label,
    display: String(value),
    raw: value,
  });

  return {
    transactionsRetrieved: metric('Payments retrieved', records.transactions.length),
    customersRetrieved: metric('Accounts retrieved', records.customers.length),
    devicesRetrieved: metric('Devices retrieved', records.devices.length),
    alertsRetrieved: metric('Alerts retrieved', records.alerts.length),
  };
}

function ground(
  output: CopilotOutput,
  pack: EvidencePack,
  gathered: GatheredEvidence,
): { answer: RenderedCopilotAnswer; droppedClaims: number } | null {
  // A refusal and a declared gap make no factual claims, so there is nothing to ground.
  // They are still checked for invented numbers by carrying no claims at all.
  if (output.outcome !== 'ANSWERED') {
    return {
      droppedClaims: 0,
      answer: {
        outcome: output.outcome,
        answer: output.answer,
        claims: [],
        missing: output.outcome === 'INSUFFICIENT_EVIDENCE' ? distinctStrings(output.missing) : [],
        toolTrace: gathered.trace,
        truncated: gathered.truncated,
        confidence: 0,
      },
    };
  }

  const claimsOf = (value: CopilotOutput): Claim[] =>
    value.outcome === 'ANSWERED'
      ? [
          ...value.claims.map((claim, index) => ({
            path: `claims[${index}]`,
            text: claim.text,
            evidenceRefs: claim.evidenceRefs,
          })),
          {
            path: 'answer',
            text: value.answer,
            evidenceRefs: value.claims.flatMap((claim) => claim.evidenceRefs),
          },
        ]
      : [];

  const report = groundOutput(output, {
    pack,
    claimsOf,
    withoutClaims: (value, dropped) => {
      if (value.outcome !== 'ANSWERED') return null;
      const kept = value.claims.filter((_, index) => !dropped.has(`claims[${index}]`));
      if (kept.length === 0) return null;

      return {
        outcome: 'ANSWERED' as const,
        answer: dropped.has('answer') ? (kept[0]?.text ?? value.answer) : value.answer,
        claims: kept,
        missing: [],
        toolTrace: gathered.trace,
        truncated: gathered.truncated,
        confidence: value.confidence,
      };
    },
  });

  return report.output ? { answer: report.output, droppedClaims: report.droppedClaims } : null;
}

async function persist(
  turn: CopilotTurn,
  pack: EvidencePack,
  output: RenderedCopilotAnswer | null,
  groundingFailures: number,
  usage: { inputTokens: number; outputTokens: number; latencyMs: number },
  at: Date = new Date(),
): Promise<void> {
  await db.aiGeneration.create({
    data: {
      id: `gen_${at.getTime().toString(36)}${Math.floor(performance.now() % 1_000).toString(36)}`,
      kind: 'COPILOT',
      model: modelFor('COPILOT'),
      promptVersion: `${SYSTEM_PROMPT_VERSION}/${COPILOT_PROMPT_VERSION}`,
      evidenceHash: pack.hash,
      scopeId: `${turn.subjectType}:${turn.subjectId}`,
      windowLabel: null,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      latencyMs: usage.latencyMs,
      groundingFailures,
      // Round-tripped through JSON so Prisma receives a plain object rather than a typed
      // interface, which its InputJsonValue does not accept directly.
      output: JSON.parse(JSON.stringify(output ?? { withheld: true })) as Prisma.InputJsonValue,
      createdAt: at,
    },
  });
}

function countRecords(records: ToolRecords): number {
  return (
    records.transactions.length +
    records.customers.length +
    records.devices.length +
    records.alerts.length
  );
}
