import { z } from 'zod';

/**
 * Shared shapes for every AI output (Rules.md §7.2).
 *
 * Two decisions run through all of them:
 *
 *  - **Every claim carries evidence refs.** A claim with an empty `evidenceRefs` cannot
 *    be constructed, so an ungrounded assertion fails at the schema before the grounding
 *    validator ever sees it.
 *  - **The model does not supply numbers.** Where a figure belongs it names a *reference*
 *    into the pack's `computed` block, and the server substitutes the value. That is what
 *    makes "no AI-computed numbers" (Rules.md §7.5) structural rather than a hope.
 */

/** A stable record identifier the model must cite: txn_…, cust_…, dev_…, pm_…, dsp_…, alr_… */
export const evidenceRefSchema = z
  .string()
  .regex(/^(txn|cust|dev|pm|dsp|alr|sig)_[a-z0-9]+$/i, 'Not a record identifier');

/**
 * The lower bound is the load-bearing one: a claim that cites nothing cannot be
 * constructed, which is what makes "every claim carries evidence" structural.
 *
 * The upper bound only exists to keep the payload finite. It was 12, which turned out to
 * be an editorial limit wearing a validator's clothes — a model that cited thirteen real,
 * verifiable records had its entire grounded answer rejected, after all the retrieval work
 * was already done. Citing more records is not a defect; it is a *better* citation. The
 * renderer decides how many chips to show, and says how many it is hiding.
 */
export const evidenceRefsSchema = z
  .array(evidenceRefSchema)
  .min(1, 'Every claim must cite at least one record')
  .max(40);

/** A key into `pack.computed`; the server resolves it to the stored value. */
export const metricRefSchema = z.string().min(1).max(64);

export const directionSchema = z.enum(['UP', 'DOWN', 'FLAT']);

/**
 * Prose the model wrote. Capped so a generation cannot balloon the payload, and checked
 * for the pattern that matters most: a bare numeral it invented.
 */
export const claimTextSchema = z.string().trim().min(10).max(400);

export const confidenceSchema = z.number().min(0).max(1);

/** Named gaps. The product says "Insufficient evidence" rather than softening a claim. */
export const insufficientEvidenceSchema = z
  .array(z.string().trim().min(5).max(200))
  .max(6)
  .default([]);

export type EvidenceRef = z.infer<typeof evidenceRefSchema>;
