import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { compareRegistry, describeMismatch, ruleIds } from '@/domain/risk-engine/registry';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Liveness plus the two things that silently break scoring: an unreachable database, and
 * a rule registry that has drifted from the Rule table (Architecture.md §11).
 *
 * Public by design — it reports status only, never data.
 */
export async function GET(): Promise<NextResponse> {
  try {
    const rules = await db.rule.findMany({ select: { id: true } });
    const mismatch = describeMismatch(compareRegistry(rules.map((rule) => rule.id)));

    if (mismatch) {
      logger.error('health check failed', { reason: 'rule registry mismatch' });
      return NextResponse.json(
        { data: { status: 'degraded', database: 'ok', ruleRegistry: 'mismatch' } },
        { status: 503 },
      );
    }

    return NextResponse.json({
      data: { status: 'ok', database: 'ok', ruleRegistry: 'ok', rules: ruleIds().length },
    });
  } catch (error) {
    logger.error('health check failed', { error });
    return NextResponse.json(
      { error: { code: 'INTERNAL', message: 'Health check failed.' } },
      { status: 503 },
    );
  }
}
