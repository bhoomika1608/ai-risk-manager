import 'server-only';
import { db } from '@/lib/db';
import { exposurePaise, portfolioScore, toBand } from '@/domain/risk-engine/score';
import { requireRole } from '@/server/auth/guard';
import type { PortfolioOverview, OverviewWindow } from '@/types/portfolio';

const WINDOW_MS: Record<OverviewWindow, number> = {
  '24h': 86_400_000,
  '7d': 604_800_000,
  '30d': 2_592_000_000,
};

export async function getPortfolioOverview(window: OverviewWindow): Promise<PortfolioOverview> {
  await requireRole('VIEWER');
  const asOf = await db.transaction.aggregate({ _max: { createdAt: true } });
  const end = asOf._max.createdAt ?? new Date();
  const start = new Date(end.getTime() - WINDOW_MS[window]);
  const priorStart = new Date(start.getTime() - WINDOW_MS[window]);

  const [current, prior, anomalies, alerts, trendRows] = await Promise.all([
    loadWindow(start, end),
    loadWindow(priorStart, start),
    db.anomaly.count({
      where: {
        windowStart: { gte: start, lte: end },
        classification: { in: ['SUSPICIOUS', 'HIGH_RISK', 'CRITICAL'] },
      },
    }),
    db.alert.findMany({
      where: { status: 'OPEN' },
      orderBy: [
        { severity: 'desc' },
        { exposurePaise: 'desc' },
        { createdAt: 'desc' },
        { id: 'asc' },
      ],
      take: 10,
      select: {
        id: true,
        title: true,
        severity: true,
        exposurePaise: true,
        createdAt: true,
        entityType: true,
        entityId: true,
        signalIds: true,
      },
    }),
    db.portfolioMetric.findMany({
      where: { windowEnd: { gte: new Date(end.getTime() - 30 * 86_400_000), lte: end } },
      orderBy: { windowStart: 'asc' },
      select: { windowStart: true, compositeScore: true },
    }),
  ]);
  const currentScore = calculateComposite(current, anomalies);
  const priorScore = calculateComposite(prior, 0);
  const deltaPercent = priorScore === 0 ? 0 : ((currentScore - priorScore) / priorScore) * 100;
  const alertRows = alerts.map((alert) => ({ ...alert, meta: parseMeta(alert.signalIds) }));

  return {
    window,
    asOf: end.toISOString(),
    composite: {
      score: currentScore,
      band: toBand(currentScore),
      deltaPercent,
      components: compositeComponents(current, anomalies),
    },
    metrics: {
      exposurePaise: current.exposure.toString(),
      suspiciousTransactions: current.suspicious,
      highRiskCustomers: current.highRiskCustomers,
      openCriticalAlerts: await db.alert.count({ where: { status: 'OPEN', severity: 'CRITICAL' } }),
      chargebackRiskRate: current.disputeRate,
      paymentAnomalyRate:
        current.transactions.length === 0 ? 0 : anomalies / current.transactions.length,
    },
    trend: trendRows.map((row) => ({
      date: row.windowStart.toISOString(),
      score: row.compositeScore,
    })),
    patterns: alertRows.slice(0, 3).map(({ meta, ...alert }) => ({
      id: alert.id,
      title: alert.title,
      severity: alert.severity,
      entityCount: Math.max(1, meta.relatedEntities.length),
      exposurePaise: alert.exposurePaise.toString(),
      firstSeen: alert.createdAt.toISOString(),
      entityType: alert.entityType,
      entityId: alert.entityId,
    })),
    incidents: alertRows.slice(0, 5).map((alert) => ({
      id: alert.id,
      title: alert.title,
      severity: alert.severity,
      exposurePaise: alert.exposurePaise.toString(),
      createdAt: alert.createdAt.toISOString(),
    })),
  };
}

async function loadWindow(start: Date, end: Date) {
  const transactions = await db.transaction.findMany({
    where: { createdAt: { gte: start, lte: end } },
    select: {
      id: true,
      customerId: true,
      amountPaise: true,
      status: true,
      riskScore: { select: { score: true, band: true } },
      disputes: { select: { id: true } },
    },
  });
  const scored = transactions.map((transaction) => ({
    amountPaise: transaction.amountPaise,
    status: transaction.status,
    score: transaction.riskScore?.score ?? 0,
    band: transaction.riskScore?.band ?? ('LOW' as const),
  }));
  const highRiskCustomers = new Set(
    transactions
      .filter((transaction) => (transaction.riskScore?.score ?? 0) >= 60)
      .map((transaction) => transaction.customerId),
  ).size;
  const disputes = transactions.reduce(
    (total, transaction) => total + transaction.disputes.length,
    0,
  );
  return {
    transactions,
    scored,
    exposure: exposurePaise(scored),
    suspicious: scored.filter((transaction) => transaction.score >= 60).length,
    highRiskCustomers,
    disputeRate: transactions.length === 0 ? 0 : disputes / transactions.length,
  };
}

function compositeComponents(data: Awaited<ReturnType<typeof loadWindow>>, anomalies: number) {
  const total = data.scored.reduce((sum, transaction) => sum + transaction.amountPaise, 0n);
  const failures = data.transactions.filter(
    (transaction) => transaction.status === 'FAILED',
  ).length;
  return [
    {
      label: 'High-risk transaction share',
      value: data.transactions.length === 0 ? 0 : data.suspicious / data.transactions.length,
    },
    { label: 'Exposure ratio', value: total === 0n ? 0 : Number(data.exposure) / Number(total) },
    {
      label: 'Payment anomalies',
      value: data.transactions.length === 0 ? 0 : anomalies / data.transactions.length,
    },
    { label: 'Chargeback-risk rate', value: data.disputeRate },
    {
      label: 'Failure rate',
      value: data.transactions.length === 0 ? 0 : failures / data.transactions.length,
    },
  ];
}
function calculateComposite(data: Awaited<ReturnType<typeof loadWindow>>, anomalies: number) {
  const components = compositeComponents(data, anomalies);
  const [highRiskShare, exposureRatio, anomalyRate, chargebackDeviation, failureDeviation] =
    components.map((component) => component.value);
  return portfolioScore({
    highRiskShare: highRiskShare ?? 0,
    exposureRatio: exposureRatio ?? 0,
    anomalyZScore: anomalyRate ?? 0,
    chargebackDeviation: chargebackDeviation ?? 0,
    failureDeviation: failureDeviation ?? 0,
  });
}
function parseMeta(value: unknown): { relatedEntities: string[] } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { relatedEntities: [] };
  const candidate = (value as Record<string, unknown>).relatedEntities;
  return {
    relatedEntities: Array.isArray(candidate)
      ? candidate.filter((item): item is string => typeof item === 'string')
      : [],
  };
}
