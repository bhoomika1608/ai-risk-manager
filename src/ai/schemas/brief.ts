import { z } from 'zod';
import {
  claimTextSchema,
  confidenceSchema,
  directionSchema,
  evidenceRefsSchema,
  insufficientEvidenceSchema,
  metricRefSchema,
} from './common';

/**
 * `generateRiskBrief` output (Architecture.md §8).
 *
 * The shape the portfolio brief must take: a headline, drivers that each cite records and
 * name a metric rather than quoting a number, what changed, and where to look next.
 */
export const briefSchema = z.object({
  headline: claimTextSchema,
  drivers: z
    .array(
      z.object({
        claim: claimTextSchema,
        evidenceRefs: evidenceRefsSchema,
        /** A key into pack.computed — the server substitutes the stored value. */
        metricRef: metricRefSchema,
        direction: directionSchema,
      }),
    )
    .min(1)
    .max(5),
  whatChanged: claimTextSchema,
  recommendedFocus: z.array(z.string().trim().min(5).max(200)).min(1).max(4),
  insufficientEvidence: insufficientEvidenceSchema,
  confidence: confidenceSchema,
});

export type BriefOutput = z.infer<typeof briefSchema>;

// The rendered shape lives in `types/ai` so components can import it without reaching
// into the AI tier (Rules.md §2).
export type { RenderedBrief } from '@/types/ai';
