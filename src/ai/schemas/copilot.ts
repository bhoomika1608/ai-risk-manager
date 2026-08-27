import { z } from 'zod';
import { claimTextSchema, confidenceSchema, evidenceRefsSchema } from './common';

/**
 * `copilotAnswer` output (Architecture.md §8).
 *
 * A discriminated union rather than one shape with optional fields. Answering,
 * declining for want of evidence, and refusing as out of scope are three different
 * things, and making them structurally distinct means a refusal can never be rendered as
 * a finding by mistake — the UI has to handle each explicitly.
 */

const answered = z.object({
  outcome: z.literal('ANSWERED'),
  answer: claimTextSchema,
  claims: z
    .array(z.object({ text: claimTextSchema, evidenceRefs: evidenceRefsSchema }))
    .min(1)
    .max(8),
  confidence: confidenceSchema,
});

const insufficient = z.object({
  outcome: z.literal('INSUFFICIENT_EVIDENCE'),
  answer: claimTextSchema,
  /** Named gaps. "Insufficient evidence" without saying what is missing is a shrug. */
  missing: z.array(z.string().trim().min(5).max(200)).min(1).max(6),
});

const outOfScope = z.object({
  outcome: z.literal('OUT_OF_SCOPE'),
  answer: claimTextSchema,
});

export const copilotSchema = z.discriminatedUnion('outcome', [answered, insufficient, outOfScope]);

export type CopilotOutput = z.infer<typeof copilotSchema>;

export type { RenderedCopilotAnswer } from '@/types/ai';
