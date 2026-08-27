import 'server-only';
import { db } from '@/lib/db';
import { logger } from '@/lib/logger';
import { RULES } from '@/domain/risk-engine/registry';
import { recordAuditEntry } from './audit.service';
import type { DemoResetResult } from '@/types/admin';

/**
 * Demo reset (PRD §6.12, Phases.md Phase 10 task 6).
 *
 * What this restores is the state a demo *dirties*: cases, decisions, notes,
 * investigations, alert assignments, rule tuning and cached AI generations. It does not
 * regenerate the synthetic world — the 25,000 seeded payments and their scores are
 * deterministic and immutable, and rebuilding them would take minutes rather than the
 * seconds a reset between rehearsals needs.
 *
 * That distinction is deliberate and worth stating plainly on the page: this is "put the
 * workflow back", not "reseed the database". Reseeding is `pnpm db:reset` at a terminal,
 * where it belongs.
 *
 * The reset is itself audited. An operation that erases the audit trail and leaves no
 * trace of having done so is exactly the kind of thing a reviewer should be able to see.
 */

export async function resetDemoState(actorId: string): Promise<DemoResetResult> {
  const startedAt = performance.now();

  const [cases, decisions, investigations, generations] = await Promise.all([
    db.case.count(),
    db.decision.count(),
    db.investigation.count(),
    db.aiGeneration.count(),
  ]);

  const alertsReopened = await db.alert.count({
    where: { OR: [{ assigneeId: { not: null } }, { status: { not: 'OPEN' } }] },
  });

  await db.$transaction(async (tx) => {
    // Notes, decisions and evidence bundles cascade from their parents.
    await tx.case.deleteMany({});
    await tx.investigation.deleteMany({});
    await tx.aiGeneration.deleteMany({});
    await tx.alert.updateMany({ data: { assigneeId: null, status: 'OPEN' } });

    for (const rule of RULES) {
      await tx.rule.update({
        where: { id: rule.id },
        data: {
          weight: rule.weight,
          params: rule.params,
          enabled: true,
          version: 1,
          updatedBy: null,
        },
      });
    }

    // Every prior entry goes, then this one is written — so the trail is never empty and
    // always names who cleared it.
    await tx.auditLog.deleteMany({});
    await recordAuditEntry(
      {
        actorId,
        action: 'DEMO_RESET',
        entityType: 'SYSTEM',
        entityId: 'demo',
        metadata: { cases, decisions, investigations, generations, alertsReopened },
      },
      tx,
    );
  });

  const result: DemoResetResult = {
    casesRemoved: cases,
    decisionsRemoved: decisions,
    investigationsRemoved: investigations,
    generationsRemoved: generations,
    rulesRestored: RULES.length,
    alertsReopened,
    durationMs: Math.round(performance.now() - startedAt),
  };

  logger.info('demo state reset', { ...result, actorId });
  return result;
}

/** What a reset would clear, so the page can say it before the operator commits. */
export async function demoStateSummary(): Promise<{
  cases: number;
  decisions: number;
  investigations: number;
  generations: number;
  tunedRules: number;
  auditEntries: number;
}> {
  const [cases, decisions, investigations, generations, rules, auditEntries] = await Promise.all([
    db.case.count(),
    db.decision.count(),
    db.investigation.count(),
    db.aiGeneration.count(),
    db.rule.count({ where: { version: { gt: 1 } } }),
    db.auditLog.count(),
  ]);

  return { cases, decisions, investigations, generations, tunedRules: rules, auditEntries };
}
