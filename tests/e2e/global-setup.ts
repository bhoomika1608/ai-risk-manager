import { PrismaClient } from '@prisma/client';

/**
 * Resets the workflow state the end-to-end suite writes.
 *
 * The suite opens real cases and moves real investigations against the seeded dataset,
 * and both carry rules that make a rerun collide with its own last run: one open case per
 * subject, and a status workflow that will not offer a transition twice. Neither is a bug
 * — they are the product working — so the fix belongs here, in the harness.
 *
 * Deleting from the test harness rather than the application is the point: nothing in
 * `src/` can delete a case, a decision, a note or an audit entry.
 *
 * The seed itself creates no investigations and no cases, so this restores the seeded
 * state exactly. Transactions, scores, alerts and users are untouched.
 */
export async function resetWorkflowState(): Promise<void> {
  const db = new PrismaClient();
  try {
    await db.auditLog.deleteMany({ where: { entityType: { in: ['CASE', 'INVESTIGATION'] } } });
    // Notes, decisions and evidence bundles cascade from their parent.
    await db.case.deleteMany({});
    await db.investigation.deleteMany({});
  } finally {
    await db.$disconnect();
  }
}

export default async function globalSetup(): Promise<void> {
  await resetWorkflowState();
}
