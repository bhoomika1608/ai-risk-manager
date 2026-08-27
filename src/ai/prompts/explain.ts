/**
 * Transaction risk explanation prompt (PRD §6.3). Versioned; stored on every generation.
 */
export const EXPLAIN_PROMPT_VERSION = 'explain-v1';

export function explainPrompt(evidence: string): string {
  return `Explain why this payment scored the way it did.

${evidence}

Produce JSON matching this shape exactly:
{
  "summary": "one sentence on why this payment is or is not concerning",
  "factors": [
    {
      "label": "what this factor is, in plain English",
      "evidenceRefs": ["identifiers from CITABLE RECORDS"],
      "severityRef": "the rule id from SIGNALS THE ENGINE FIRED that this factor corresponds to"
    }
  ],
  "humanMustVerify": ["what a person should check before acting on this"],
  "insufficientEvidence": ["anything you could not support"],
  "confidence": 0.0
}

Rules for this explanation:
- One factor per rule that fired. Do not invent a factor with no signal behind it.
- The observed values, thresholds and baselines are already displayed to the analyst
  beside the score. Say what they mean together; do not restate them as numbers.
- humanMustVerify must never be empty. There is always something a person should check,
  and the most useful entry is often the benign explanation you cannot rule out.
- Set confidence to the PACK_CONFIDENCE value given above.
- Return only the JSON object.`;
}
