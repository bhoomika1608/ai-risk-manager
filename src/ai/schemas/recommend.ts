import { z } from 'zod';
import { claimTextSchema, confidenceSchema, evidenceRefsSchema } from './common';

/**
 * `recommendAction` output (Architecture.md §8, PRD §6.7).
 *
 * The enum is the same one the human decision uses, which is deliberate: the model
 * proposes an option a person already has, rather than inventing an operation the product
 * cannot perform. Nothing consumes this to *do* anything — it is rendered above a hard
 * divider, and a human clicks (Rules.md §0.3).
 *
 * `humanMustVerify` is non-empty by construction. A recommendation that claims nothing
 * needs checking is either trivial or overconfident, and both are worse than a short list
 * of things to confirm first.
 */
export const RECOMMENDED_ACTIONS = [
  'APPROVE',
  'REJECT',
  'ESCALATE',
  'MARK_FALSE_POSITIVE',
] as const;

export const recommendSchema = z.object({
  action: z.enum(RECOMMENDED_ACTIONS),
  headline: z.string().trim().min(10).max(120),
  rationale: claimTextSchema,
  evidenceRefs: evidenceRefsSchema,
  /** Whether acting on this could be undone, so a reader can weigh the cost of being wrong. */
  reversible: z.boolean(),
  humanMustVerify: z.array(z.string().trim().min(10).max(240)).min(1).max(5),
  confidence: confidenceSchema,
});

export type RecommendOutput = z.infer<typeof recommendSchema>;

export type { RenderedRecommendation } from '@/types/ai';
