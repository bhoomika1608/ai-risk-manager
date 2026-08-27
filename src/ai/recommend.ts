import 'server-only';
import { recommendSchema, type RecommendOutput } from './schemas/recommend';
import { distinctStrings } from '@/lib/refs';
import { RECOMMEND_PROMPT_VERSION, recommendPrompt } from './prompts/recommend';
import { findCachedGeneration, runGeneration, type GenerationResult } from './generate';
import type { EvidencePack } from '@/types/evidence';
import type { RenderedRecommendation } from '@/types/ai';
import type { Claim } from './grounding';

/**
 * Recommendation generation (PRD §6.7).
 *
 * The same pipeline as every other AI surface — pack, schema, grounding, provenance — so
 * the output with the most consequence attached to it gets no weaker treatment than the
 * ones with less.
 *
 * The pack passed in is the case's **frozen bundle**, not live data. A recommendation
 * that reasoned over records the operator cannot see would be unreviewable, and a
 * recommendation that silently changed under a rescore would make the audit trail a lie.
 */

function claimsOf(output: RecommendOutput): Claim[] {
  return [
    { path: 'rationale', text: output.rationale, evidenceRefs: output.evidenceRefs },
    { path: 'headline', text: output.headline, evidenceRefs: output.evidenceRefs },
  ];
}

function render(pack: EvidencePack) {
  return (output: RecommendOutput, dropped: ReadonlySet<string>): RenderedRecommendation | null => {
    // The rationale is the recommendation. Without it there is nothing to review, and a
    // bare action with no reasoning is exactly the output this product must not produce.
    if (dropped.has('rationale')) return null;

    return {
      action: output.action,
      headline: dropped.has('headline') ? output.rationale.slice(0, 120) : output.headline,
      rationale: output.rationale,
      evidenceRefs: output.evidenceRefs,
      reversible: output.reversible,
      humanMustVerify: distinctStrings(output.humanMustVerify),
      confidence: pack.confidence,
    };
  };
}

export async function recommendAction(
  pack: EvidencePack,
  context: { caseId: string; reason: string; allowCache?: boolean },
): Promise<GenerationResult<RenderedRecommendation>> {
  if (context.allowCache !== false) {
    const cached = await findCachedGeneration<RenderedRecommendation>(
      'RECOMMENDATION',
      pack.hash,
      (output) => (isRendered(output) ? output : null),
    );
    if (cached) return { ...cached, confidence: pack.confidence };
  }

  return runGeneration({
    kind: 'RECOMMENDATION',
    tier: 'SYNTHESIS',
    promptVersion: RECOMMEND_PROMPT_VERSION,
    pack,
    caseId: context.caseId,
    buildPrompt: (evidence) => recommendPrompt({ evidence, reason: context.reason }),
    schema: recommendSchema,
    claimsOf,
    render: render(pack),
  });
}

function isRendered(value: unknown): value is RenderedRecommendation {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<RenderedRecommendation>;
  return (
    typeof candidate.action === 'string' &&
    typeof candidate.rationale === 'string' &&
    Array.isArray(candidate.humanMustVerify)
  );
}
