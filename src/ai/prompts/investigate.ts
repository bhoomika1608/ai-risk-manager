/**
 * Investigation synthesis prompt (PRD §6.5). Versioned; stored on every generation.
 */
export const INVESTIGATE_PROMPT_VERSION = 'investigate-v1';

export function investigatePrompt(evidence: string): string {
  return `Synthesise what this investigation shows.

${evidence}

Produce JSON matching this shape exactly:
{
  "finding": "what the evidence shows, in two or three sentences",
  "patternName": "a short name for the pattern, e.g. 'Shared-device account cluster'",
  "scope": {
    "entityRefs": ["the identifiers this pattern covers"],
    "transactionCountRef": "the COMPUTED METRICS key holding the payment count",
    "exposureRef": "the COMPUTED METRICS key holding the value at stake"
  },
  "narrative": [
    { "step": "one step in how this pattern formed", "evidenceRefs": ["identifiers"] }
  ],
  "alternativeExplanations": ["a benign reading the evidence does not rule out"],
  "confidence": 0.0
}

Rules for this synthesis:
- The narrative is chronological: how the pattern formed, step by step, each step cited.
- Name metric keys for the count and the value. Never write a figure into your prose.
- alternativeExplanations must never be empty. A shared device can be a family tablet; a
  burst of payments can be a legitimate sale. State the innocent reading you cannot rule
  out — an analyst who is only shown the incriminating reading is being misled.
- Set confidence to the PACK_CONFIDENCE value given above.
- Return only the JSON object.`;
}
