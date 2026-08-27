/**
 * Portfolio risk brief prompt (PRD §6.2). Versioned; stored on every generation.
 */
export const BRIEF_PROMPT_VERSION = 'brief-v1';

export function briefPrompt(evidence: string): string {
  return `Write the risk brief for this portfolio window.

${evidence}

Produce JSON matching this shape exactly:
{
  "headline": "one sentence on the portfolio's risk posture right now",
  "drivers": [
    {
      "claim": "what is driving risk, stated concretely",
      "evidenceRefs": ["identifiers from CITABLE RECORDS that evidence this driver"],
      "metricRef": "the COMPUTED METRICS key this driver is measured by",
      "direction": "UP | DOWN | FLAT"
    }
  ],
  "whatChanged": "what is different from the previous comparable window",
  "recommendedFocus": ["where an analyst should look first"],
  "insufficientEvidence": ["anything you could not support with the evidence given"],
  "confidence": 0.0
}

Rules for this brief:
- Between one and five drivers. Prefer two or three real ones over five thin ones.
- Every driver cites records and names a metric key. Never write a figure in the prose.
- whatChanged must be grounded in the delta metric, not guessed.
- Set confidence to the PACK_CONFIDENCE value given above.
- Return only the JSON object.`;
}
