/**
 * Recommendation prompt (PRD §6.7). Versioned; stored on every generation.
 *
 * The instruction to recommend the *least* severe action the evidence supports is not
 * politeness. This model's output sits in front of an operator under time pressure, and a
 * system that reaches for the strongest action by default teaches them to stop reading.
 */
export const RECOMMEND_PROMPT_VERSION = 'recommend-v1';

export function recommendPrompt(input: { evidence: string; reason: string }): string {
  return `Recommend what a human analyst should decide about this case.

CASE REASON (written by the analyst who opened it):
${input.reason.replaceAll('<', '\\u003c').replaceAll('>', '\\u003e')}

${input.evidence}

Produce JSON matching this shape exactly:
{
  "action": "APPROVE" | "REJECT" | "ESCALATE" | "MARK_FALSE_POSITIVE",
  "headline": "the recommendation in one line",
  "rationale": "why, in two or three sentences, grounded in the evidence above",
  "evidenceRefs": ["identifiers this rests on"],
  "reversible": true,
  "humanMustVerify": ["something a person must confirm before acting"],
  "confidence": 0.0
}

What the actions mean here:
- APPROVE — the evidence supports treating this as confirmed fraud.
- REJECT — the evidence does not support the concern; close it with no action.
- ESCALATE — this needs a more senior reviewer or information you do not have.
- MARK_FALSE_POSITIVE — the rules fired on behaviour that is legitimate.

Rules for this recommendation:
- You are advising, not deciding. A person will choose, and their name goes on it.
- Recommend the least severe action the evidence actually supports. If the evidence is
  thin, ESCALATE rather than reaching for APPROVE.
- humanMustVerify must never be empty. List what a person should confirm before acting —
  the things you cannot see from the records alone.
- Set reversible to false only where acting would be hard to undo.
- Every claim in the rationale must cite identifiers that appear in the evidence above.
- Never write a figure that does not appear in the evidence.
- Set confidence to the PACK_CONFIDENCE value given above.
- Return only the JSON object.`;
}
