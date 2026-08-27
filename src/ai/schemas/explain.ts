import { z } from 'zod';
import {
  claimTextSchema,
  confidenceSchema,
  evidenceRefsSchema,
  insufficientEvidenceSchema,
} from './common';

/**
 * `explainTransactionRisk` output (Architecture.md §8).
 *
 * `severityRef` names one of the signals in the pack rather than restating its numbers:
 * the observed value, threshold and baseline are already displayed beside the score by
 * the deterministic decomposition, and the AI's job is to say what they mean together.
 *
 * `humanMustVerify` is mandatory and non-empty. An explanation that leaves nothing for a
 * person to check is an explanation asking to be trusted rather than examined.
 */
export const explainSchema = z.object({
  summary: claimTextSchema,
  factors: z
    .array(
      z.object({
        label: z.string().trim().min(5).max(160),
        evidenceRefs: evidenceRefsSchema,
        /** A rule id present in the pack's signals. */
        severityRef: z.string().trim().min(2).max(64),
      }),
    )
    .min(1)
    .max(6),
  humanMustVerify: z.array(z.string().trim().min(5).max(200)).min(1).max(5),
  insufficientEvidence: insufficientEvidenceSchema,
  confidence: confidenceSchema,
});

export type ExplainOutput = z.infer<typeof explainSchema>;

export type { RenderedExplanation } from '@/types/ai';
