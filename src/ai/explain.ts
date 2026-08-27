import 'server-only';
import { explainSchema, type ExplainOutput, type RenderedExplanation } from './schemas/explain';
import { distinctStrings } from '@/lib/refs';
import { EXPLAIN_PROMPT_VERSION, explainPrompt } from './prompts/explain';
import { findCachedGeneration, runGeneration, type GenerationResult } from './generate';
import { RULES } from '@/domain/risk-engine/registry';
import type { EvidencePack } from '@/types/evidence';
import type { Claim } from './grounding';

/**
 * The transaction risk explanation (PRD §6.3).
 *
 * Each factor must name a rule that actually fired on this payment; one naming a rule
 * absent from the pack is dropped, which is how an invented factor is caught.
 */

const RULE_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

function claimsOf(output: ExplainOutput): Claim[] {
  return [
    ...output.factors.map((factor, index) => ({
      path: `factors[${index}]`,
      text: factor.label,
      evidenceRefs: factor.evidenceRefs,
    })),
    {
      path: 'summary',
      text: output.summary,
      evidenceRefs: output.factors.flatMap((factor) => factor.evidenceRefs),
    },
  ];
}

function render(pack: EvidencePack) {
  const firedRuleIds = new Set(pack.computed.topSignals.map((signal) => signal.ruleId));

  return (output: ExplainOutput, dropped: ReadonlySet<string>): RenderedExplanation | null => {
    const factors = output.factors
      .map((factor, index) => ({ factor, path: `factors[${index}]` }))
      .filter(({ path }) => !dropped.has(path))
      // A factor naming a rule that did not fire is describing something that did not
      // happen, whatever it cited.
      .filter(({ factor }) => firedRuleIds.has(factor.severityRef))
      .map(({ factor }) => ({
        label: factor.label,
        evidenceRefs: factor.evidenceRefs,
        ruleId: factor.severityRef,
        ruleName: RULE_BY_ID.get(factor.severityRef)?.name ?? factor.severityRef,
      }));

    if (factors.length === 0) return null;

    return {
      summary: dropped.has('summary') ? (factors[0]?.label ?? output.summary) : output.summary,
      factors,
      humanMustVerify: distinctStrings(output.humanMustVerify),
      insufficientEvidence: distinctStrings(output.insufficientEvidence),
      confidence: pack.confidence,
    };
  };
}

export async function explainTransactionRisk(
  pack: EvidencePack,
  options: { allowCache?: boolean } = {},
): Promise<GenerationResult<RenderedExplanation>> {
  if (options.allowCache !== false) {
    const cached = await findCachedGeneration<RenderedExplanation>(
      'EXPLAIN',
      pack.hash,
      (output) => (isRenderedExplanation(output) ? output : null),
    );
    if (cached) return { ...cached, confidence: pack.confidence };
  }

  return runGeneration({
    kind: 'EXPLAIN',
    tier: 'COPILOT',
    promptVersion: EXPLAIN_PROMPT_VERSION,
    pack,
    buildPrompt: explainPrompt,
    schema: explainSchema,
    claimsOf,
    render: render(pack),
  });
}

function isRenderedExplanation(value: unknown): value is RenderedExplanation {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<RenderedExplanation>;
  return typeof candidate.summary === 'string' && Array.isArray(candidate.factors);
}
