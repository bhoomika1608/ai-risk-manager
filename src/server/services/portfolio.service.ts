import 'server-only';
import { db } from '@/lib/db';
import { logger } from '@/lib/logger';
import { mean, rateShift, stdDev, zScore } from '@/domain/stats';
import { MS_PER_DAY, startOfUtcDay } from '@/domain/stats/windows';
import { exposurePaise, portfolioScore, toBand } from '@/domain/risk-engine/score';

/**
 * Daily portfolio metrics (Phase 2, task 9; PRD RS-5).
 *
 * Materialised per day so the overview and trend views read one small table instead of
 * aggregating 25,000 rows on every request.
 */

const ANOMALY_BASELINE_DAYS = 14;

export interface PortfolioRunResult {
  days: number;
  latestScore: number | null;
  durationMs: number;
}

export async function materialisePortfolioMetrics(): Promise<PortfolioRunResult> {
  const startedAt = performance.now();

  const [transactions, disputes, anomalies] = await Promise.all([
    db.transaction.findMany({
      select: {
        id: true,
        createdAt: true,
        status: true,
        amountPaise: true,
        riskScore: { select: { score: true, band: true } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    db.dispute.findMany({ select: { openedAt: true } }),
    db.anomaly.findMany({ select: { windowStart: true } }),
  ]);

  if (transactions.length === 0) {
    return { days: 0, latestScore: null, durationMs: Math.round(performance.now() - startedAt) };
  }

  const byDay = new Map<number, typeof transactions>();
  for (const transaction of transactions) {
    const key = startOfUtcDay(transaction.createdAt).getTime();
    const bucket = byDay.get(key);
    if (bucket) bucket.push(transaction);
    else byDay.set(key, [transaction]);
  }

  const disputesByDay = countByDay(disputes.map((dispute) => dispute.openedAt));
  const anomaliesByDay = countByDay(anomalies.map((anomaly) => anomaly.windowStart));

  const days = [...byDay.keys()].sort((a, b) => a - b);
  const portfolioFailureRate =
    transactions.filter((t) => t.status === 'FAILED').length / transactions.length;
  const portfolioDisputeRate = disputes.length / transactions.length;

  const rows = days.map((day, index) => {
    const dayTransactions = byDay.get(day) ?? [];
    const scored = dayTransactions.map((transaction) => ({
      amountPaise: transaction.amountPaise,
      status: transaction.status,
      score: transaction.riskScore?.score ?? 0,
      band: transaction.riskScore?.band ?? ('LOW' as const),
    }));

    const totalValue = scored.reduce((sum, entry) => sum + entry.amountPaise, 0n);
    const exposure = exposurePaise(scored);
    const highRisk = scored.filter((entry) => entry.score >= 60).length;
    const failures = dayTransactions.filter((t) => t.status === 'FAILED').length;

    const anomalyHistory = days
      .slice(Math.max(0, index - ANOMALY_BASELINE_DAYS), index)
      .map((key) => anomaliesByDay.get(key) ?? 0);
    const anomalyCount = anomaliesByDay.get(day) ?? 0;
    const anomalyDeviation = stdDev(anomalyHistory);
    const anomalyZ =
      anomalyHistory.length >= 5 && anomalyDeviation > 0
        ? zScore(anomalyCount, mean(anomalyHistory), anomalyDeviation)
        : 0;

    const dayFailureRate = dayTransactions.length > 0 ? failures / dayTransactions.length : 0;
    const dayDisputeRate =
      dayTransactions.length > 0 ? (disputesByDay.get(day) ?? 0) / dayTransactions.length : 0;

    const compositeScore = portfolioScore({
      highRiskShare: dayTransactions.length > 0 ? highRisk / dayTransactions.length : 0,
      exposureRatio: totalValue > 0n ? Number(exposure) / Number(totalValue) : 0,
      anomalyZScore: Math.max(0, anomalyZ),
      chargebackDeviation: Math.max(0, rateShift(dayDisputeRate, portfolioDisputeRate)),
      failureDeviation: Math.max(0, rateShift(dayFailureRate, portfolioFailureRate)),
    });

    return {
      id: `pmt_${new Date(day).toISOString().slice(0, 10)}`,
      windowStart: new Date(day),
      windowEnd: new Date(day + MS_PER_DAY),
      compositeScore,
      band: toBand(compositeScore),
      exposurePaise: exposure,
      metrics: {
        transactions: dayTransactions.length,
        highRiskTransactions: highRisk,
        failures,
        failureRate: round4(dayFailureRate),
        disputes: disputesByDay.get(day) ?? 0,
        disputeRate: round4(dayDisputeRate),
        anomalies: anomalyCount,
        anomalyZScore: round4(anomalyZ),
        totalValuePaise: totalValue.toString(),
      },
    };
  });

  await db.portfolioMetric.deleteMany();
  await db.portfolioMetric.createMany({ data: rows });

  const durationMs = Math.round(performance.now() - startedAt);
  logger.info('portfolio metrics materialised', { days: rows.length, durationMs });

  return {
    days: rows.length,
    latestScore: rows.at(-1)?.compositeScore ?? null,
    durationMs,
  };
}

function countByDay(dates: readonly Date[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const date of dates) {
    const key = startOfUtcDay(date).getTime();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
