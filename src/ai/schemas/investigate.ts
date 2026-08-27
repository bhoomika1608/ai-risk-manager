import { z } from 'zod';
import { claimTextSchema, confidenceSchema, evidenceRefsSchema } from './common';

/**
 * `synthesizeInvestigation` output (Architecture.md §8).
 *
 * `alternativeExplanations` is mandatory and non-empty, by explicit instruction in the
 * architecture: a risk analyst who never considers the benign reading is a liability, and
 * so is an AI that does the same. A shared device really can be a family tablet, and the
 * synthesis has to say so.
 */
export const investigateSchema = z.object({
  finding: claimTextSchema,
  patternName: z.string().trim().min(3).max(80),
  scope: z.object({
    entityRefs: evidenceRefsSchema,
    /** A key into pack.computed; the server substitutes the figure. */
    transactionCountRef: z.string().trim().min(1).max(64),
    exposureRef: z.string().trim().min(1).max(64),
  }),
  narrative: z
    .array(z.object({ step: claimTextSchema, evidenceRefs: evidenceRefsSchema }))
    .min(1)
    .max(6),
  alternativeExplanations: z.array(z.string().trim().min(10).max(240)).min(1).max(4),
  confidence: confidenceSchema,
});

export type InvestigateOutput = z.infer<typeof investigateSchema>;

export type { RenderedInvestigation } from '@/types/ai';
