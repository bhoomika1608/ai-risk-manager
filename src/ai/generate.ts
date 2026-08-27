import 'server-only';
import type { AiGenerationKind, Prisma } from '@prisma/client';
import type { z } from 'zod';
import { db } from '@/lib/db';
import { AiError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { complete, isAiEnabled, type ModelTier } from './client';
import { groundOutput, parseModelJson, type Claim, type GroundingFailure } from './grounding';
import { serialiseEvidencePack } from './pack';
import { SYSTEM_PROMPT, SYSTEM_PROMPT_VERSION } from './prompts/system';
import type { EvidencePack } from '@/types/evidence';

/**
 * One generation, end to end (Architecture.md §8): pack → model → schema → grounding →
 * persistence. Both AI routes go through here so none of those steps can be skipped in
 * one place and not another.
 *
 * Nothing this module writes touches a domain table. It writes `AiGeneration` and nothing
 * else (Rules.md §7.6).
 */

export interface GenerationRequest<TParsed, TRendered> {
  kind: AiGenerationKind;
  tier: ModelTier;
  promptVersion: string;
  pack: EvidencePack;
  buildPrompt: (evidence: string) => string;
  schema: z.ZodType<TParsed>;
  claimsOf: (output: TParsed) => Claim[];
  metricRefsOf?: (output: TParsed) => Array<{ path: string; key: string }>;
  render: (output: TParsed, dropped: ReadonlySet<string>) => TRendered | null;
  /** Attaches the stored generation to a case, so its audit trail can show it. */
  caseId?: string;
}

export interface GenerationResult<TRendered> {
  /** The stored `AiGeneration` row, so a decision can cite the recommendation it saw. */
  generationId: string;
  output: TRendered;
  model: string;
  promptVersion: string;
  evidenceHash: string;
  confidence: number;
  generatedAt: string;
  cached: boolean;
  sourceCount: number;
  droppedClaims: number;
  truncated: boolean;
}

export async function runGeneration<TParsed, TRendered>(
  request: GenerationRequest<TParsed, TRendered>,
): Promise<GenerationResult<TRendered>> {
  if (!isAiEnabled()) {
    throw new AiError(
      'AI_UNAVAILABLE',
      'AI_ENABLED is false or no API key is configured',
      'AI analysis is switched off for this deployment.',
    );
  }

  const evidence = serialiseEvidencePack(request.pack);
  const completion = await complete({
    tier: request.tier,
    system: SYSTEM_PROMPT,
    prompt: request.buildPrompt(evidence),
  });

  const parsed = parseModelJson(completion.text, request.schema);
  if (!parsed.ok) {
    // The raw output stays in the log, never in the response (Rules.md §5).
    logger.error('ai output failed schema validation', {
      kind: request.kind,
      model: completion.model,
      evidenceHash: request.pack.hash,
    });
    await persist(request, completion, null, 0);
    throw new AiError(
      'AI_MALFORMED',
      parsed.reason,
      'The analysis could not be read back in the expected form.',
    );
  }

  const report = groundOutput(parsed.value, {
    pack: request.pack,
    claimsOf: request.claimsOf,
    withoutClaims: request.render,
    ...(request.metricRefsOf ? { metricRefsOf: request.metricRefsOf } : {}),
  });

  if (report.rejected || report.output === null) {
    await persist(request, completion, null, report.droppedClaims);
    throw new AiError(
      'AI_UNGROUNDED',
      `${report.droppedClaims} of ${report.droppedClaims + report.keptClaims} claims could not be verified`,
      'This analysis could not be verified against source records and was withheld.',
    );
  }

  const generatedAt = new Date();
  const generationId = await persist(
    request,
    completion,
    report.output,
    report.droppedClaims,
    generatedAt,
  );

  return {
    generationId,
    output: report.output,
    model: completion.model,
    promptVersion: request.promptVersion,
    evidenceHash: request.pack.hash,
    confidence: request.pack.confidence,
    generatedAt: generatedAt.toISOString(),
    cached: false,
    sourceCount: countSources(request.pack),
    droppedClaims: report.droppedClaims,
    truncated: request.pack.truncated,
  };
}

/**
 * Provenance for every generation, successful or not (Rules.md §7.10).
 *
 * A rejected generation is recorded too: the count of grounding failures is the metric
 * that tells us whether the model is drifting, and it only exists if failures are stored.
 */
async function persist<TParsed, TRendered>(
  request: GenerationRequest<TParsed, TRendered>,
  completion: { model: string; inputTokens: number; outputTokens: number; latencyMs: number },
  output: TRendered | null,
  groundingFailures: number,
  at: Date = new Date(),
): Promise<string> {
  const id = `gen_${at.getTime().toString(36)}${Math.floor(performance.now() % 1_000).toString(36)}`;
  await db.aiGeneration.create({
    data: {
      id,
      kind: request.kind,
      model: completion.model,
      promptVersion: `${SYSTEM_PROMPT_VERSION}/${request.promptVersion}`,
      evidenceHash: request.pack.hash,
      scopeId: request.pack.scope.id ?? request.pack.scope.type,
      windowLabel: request.pack.window.label,
      inputTokens: completion.inputTokens,
      outputTokens: completion.outputTokens,
      latencyMs: completion.latencyMs,
      groundingFailures,
      output: (output ?? { withheld: true }) as Prisma.InputJsonValue,
      ...(request.caseId ? { caseId: request.caseId } : {}),
      createdAt: at,
    },
  });
  return id;
}

function countSources(pack: EvidencePack): number {
  return (
    pack.records.transactions.length +
    pack.records.customers.length +
    pack.records.devices.length +
    pack.records.alerts.length
  );
}

/**
 * Looks for a usable earlier generation of the same thing.
 *
 * Keyed on the evidence hash, so the cache invalidates itself the moment the underlying
 * data changes — there is no separate dataset version to remember to bump, and a stale
 * brief cannot outlive the numbers it describes.
 */
export async function findCachedGeneration<TRendered>(
  kind: AiGenerationKind,
  evidenceHash: string,
  parse: (output: unknown) => TRendered | null,
): Promise<GenerationResult<TRendered> | null> {
  const row = await db.aiGeneration.findFirst({
    where: { kind, evidenceHash, groundingFailures: { lt: 1 } },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      model: true,
      promptVersion: true,
      evidenceHash: true,
      windowLabel: true,
      output: true,
      createdAt: true,
      groundingFailures: true,
    },
  });
  if (!row) return null;

  const output = parse(row.output);
  if (!output) return null;

  return {
    generationId: row.id,
    output,
    model: row.model,
    promptVersion: row.promptVersion,
    evidenceHash: row.evidenceHash,
    confidence: 0,
    generatedAt: row.createdAt.toISOString(),
    cached: true,
    sourceCount: 0,
    droppedClaims: row.groundingFailures,
    truncated: false,
  };
}

export type { GroundingFailure };
