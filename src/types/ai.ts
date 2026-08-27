/**
 * What the AI tier hands the view layer.
 *
 * These live here, not beside the schemas, because `components/**` may not import
 * `src/ai/**` (Rules.md §2). Components receive validated, grounded output as props and
 * have no way to reach the model, the prompts or the raw response.
 *
 * Every figure in these shapes was substituted by the server from the evidence pack. A
 * number that reached the view from the model itself would be a defect.
 */

export type ClaimDirection = 'UP' | 'DOWN' | 'FLAT';

export interface RenderedBriefDriver {
  claim: string;
  evidenceRefs: string[];
  metricLabel: string;
  metricValue: string;
  direction: ClaimDirection;
}

export interface RenderedBrief {
  headline: string;
  drivers: RenderedBriefDriver[];
  whatChanged: string;
  recommendedFocus: string[];
  insufficientEvidence: string[];
  confidence: number;
}

export interface RenderedExplanationFactor {
  label: string;
  evidenceRefs: string[];
  ruleId: string;
  ruleName: string;
}

export interface RenderedExplanation {
  summary: string;
  factors: RenderedExplanationFactor[];
  humanMustVerify: string[];
  insufficientEvidence: string[];
  confidence: number;
}

/**
 * A copilot turn. Three outcomes, kept distinct in the type so the view cannot render a
 * refusal as though it were a finding.
 */
export type CopilotOutcome = 'ANSWERED' | 'INSUFFICIENT_EVIDENCE' | 'OUT_OF_SCOPE';

export interface CopilotClaim {
  text: string;
  evidenceRefs: string[];
}

export interface ToolTraceEntry {
  name: string;
  summary: string;
  rowCount: number;
}

export interface RenderedCopilotAnswer {
  outcome: CopilotOutcome;
  answer: string;
  claims: CopilotClaim[];
  /** Named gaps when the outcome is INSUFFICIENT_EVIDENCE. */
  missing: string[];
  toolTrace: ToolTraceEntry[];
  /** True when evidence was dropped to fit the context budget; disclosed to the reader. */
  truncated: boolean;
  confidence: number;
}

export interface RenderedInvestigation {
  finding: string;
  patternName: string;
  scope: {
    entityRefs: string[];
    transactionCountLabel: string;
    transactionCountValue: string;
    exposureLabel: string;
    exposureValue: string;
  };
  narrative: Array<{ step: string; evidenceRefs: string[] }>;
  alternativeExplanations: string[];
  confidence: number;
}

/**
 * A recommendation, as rendered. The action enum is the same one the human decision uses,
 * so the model proposes an option a person already has rather than inventing an operation
 * the product cannot perform.
 */
export interface RenderedRecommendation {
  action: 'APPROVE' | 'REJECT' | 'ESCALATE' | 'MARK_FALSE_POSITIVE';
  headline: string;
  rationale: string;
  evidenceRefs: string[];
  reversible: boolean;
  humanMustVerify: string[];
  confidence: number;
}

/** Provenance shown in the panel footer, so a reader can weigh what they just read. */
export interface AiGenerationMeta {
  model: string;
  generatedAt: string;
  cached: boolean;
  sourceCount: number;
  droppedClaims: number;
  truncated: boolean;
}

export interface AiBriefResponse extends AiGenerationMeta {
  output: RenderedBrief;
}

export interface AiExplanationResponse extends AiGenerationMeta {
  output: RenderedExplanation;
}

export interface AiCopilotResponse extends AiGenerationMeta {
  output: RenderedCopilotAnswer;
}

export interface AiInvestigationResponse extends AiGenerationMeta {
  output: RenderedInvestigation;
}

export interface AiRecommendationResponse extends AiGenerationMeta {
  output: RenderedRecommendation;
  /** The stored generation's id, cited by a decision taken against it. */
  generationId: string;
}
