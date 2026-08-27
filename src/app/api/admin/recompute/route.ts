import { NextResponse } from 'next/server';
import { requireRole } from '@/server/auth/guard';
import { runScoring } from '@/server/services/scoring.service';
import { generateAlerts } from '@/server/services/alert.service';
import { runAnomalyDetection } from '@/server/services/anomaly.service';
import { materialisePortfolioMetrics } from '@/server/services/portfolio.service';
import { rebuildEntityGraph } from '@/server/services/graph.service';
import { enforceRateLimit } from '@/lib/rate-limit';
import { isAppError, toPublicError } from '@/lib/errors';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Rescore the dataset from the current rule set (MANAGER only).
 *
 * Deliberately a separate, explicit action from editing a rule. A tuning changes what the
 * product will flag from now on; rescoring restates the past, and restating the past is
 * something a person should have to ask for by name (Rules.md §8.9).
 *
 * Order matters: the graph feeds cluster signals into scoring, scoring feeds alerts, and
 * anomalies raise alerts of their own, so metrics are materialised last.
 */
export async function POST(): Promise<NextResponse> {
  try {
    const actor = await requireRole('MANAGER');
    enforceRateLimit(`admin:recompute:${actor.id}`, 2);

    const startedAt = performance.now();
    const graph = await rebuildEntityGraph();
    const scoring = await runScoring();
    const alerts = await generateAlerts();
    const anomalies = await runAnomalyDetection();
    const metrics = await materialisePortfolioMetrics();

    const result = {
      links: graph.links,
      transactionsScored: scoring.transactionsScored,
      signalsWritten: scoring.signalsWritten,
      alerts: alerts.alerts,
      anomalies: anomalies.anomalies,
      metricDays: metrics.days,
      durationMs: Math.round(performance.now() - startedAt),
    };

    logger.info('dataset recomputed', { ...result, actorId: actor.id });
    return NextResponse.json({ data: result });
  } catch (error) {
    logger.warn('recompute failed', { error });
    const body = toPublicError(error);
    return NextResponse.json(
      { error: body },
      { status: isAppError(error) ? error.httpStatus : 500 },
    );
  }
}
