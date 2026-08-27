import 'server-only';
import { investigateSchema, type InvestigateOutput } from './schemas/investigate';
import { distinctStrings } from '@/lib/refs';
import { INVESTIGATE_PROMPT_VERSION, investigatePrompt } from './prompts/investigate';
import { findCachedGeneration, runGeneration, type GenerationResult } from './generate';
import type { EvidencePack } from '@/types/evidence';
import type { RenderedInvestigation } from '@/types/ai';
import type { Claim } from './grounding';

/**
 * Investigation synthesis (Architecture.md §8).
 *
 * Reuses the Phase 6 pipeline unchanged — pack, schema, grounding, provenance — so this
 * cannot drift from the guarantees the brief and the explanation already carry.
 */

function claimsOf(output: InvestigateOutput): Claim[] {
  return [
    ...output.narrative.map((entry, index) => ({
      path: `narrative[${index}]`,
      text: entry.step,
      evidenceRefs: entry.evidenceRefs,
    })),
    { path: 'finding', text: output.finding, evidenceRefs: output.scope.entityRefs },
  ];
}

function metricRefsOf(output: InvestigateOutput) {
  return [
    { path: 'scope.count', key: output.scope.transactionCountRef },
    { path: 'scope.exposure', key: output.scope.exposureRef },
  ];
}

function render(pack: EvidencePack) {
  return (
    output: InvestigateOutput,
    dropped: ReadonlySet<string>,
  ): RenderedInvestigation | null => {
    const narrative = output.narrative
      .map((entry, index) => ({ entry, path: `narrative[${index}]` }))
      .filter(({ path }) => !dropped.has(path))
      .map(({ entry }) => ({ step: entry.step, evidenceRefs: entry.evidenceRefs }));

    if (narrative.length === 0) return null;
    if (dropped.has('scope.count') || dropped.has('scope.exposure')) return null;

    const count = pack.computed.metrics[output.scope.transactionCountRef];
    const exposure = pack.computed.metrics[output.scope.exposureRef];

    return {
      finding: dropped.has('finding') ? (narrative[0]?.step ?? output.finding) : output.finding,
      patternName: output.patternName,
      scope: {
        entityRefs: output.scope.entityRefs,
        transactionCountLabel: count?.label ?? output.scope.transactionCountRef,
        // Substituted from the pack, never taken from the model.
        transactionCountValue: count?.display ?? '—',
        exposureLabel: exposure?.label ?? output.scope.exposureRef,
        exposureValue: exposure?.display ?? '—',
      },
      narrative,
      alternativeExplanations: distinctStrings(output.alternativeExplanations),
      confidence: pack.confidence,
    };
  };
}

export async function synthesizeInvestigation(
  pack: EvidencePack,
  options: { allowCache?: boolean } = {},
): Promise<GenerationResult<RenderedInvestigation>> {
  if (options.allowCache !== false) {
    const cached = await findCachedGeneration<RenderedInvestigation>(
      'INVESTIGATION',
      pack.hash,
      (output) => (isRenderedInvestigation(output) ? output : null),
    );
    if (cached) return { ...cached, confidence: pack.confidence };
  }

  return runGeneration({
    kind: 'INVESTIGATION',
    tier: 'SYNTHESIS',
    promptVersion: INVESTIGATE_PROMPT_VERSION,
    pack,
    buildPrompt: investigatePrompt,
    schema: investigateSchema,
    claimsOf,
    metricRefsOf,
    render: render(pack),
  });
}

function isRenderedInvestigation(value: unknown): value is RenderedInvestigation {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<RenderedInvestigation>;
  return typeof candidate.finding === 'string' && Array.isArray(candidate.narrative);
}
