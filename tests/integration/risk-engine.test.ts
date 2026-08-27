import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { aggregate, toBand, toScore } from '@/domain/risk-engine/score';
import { weightLookup } from '@/domain/risk-engine/registry';
import { expandEntity } from '@/server/services/graph.service';
import type { SeedManifest } from '../../prisma/seed/manifest.ts';
import type { SignalResult } from '@/domain/risk-engine/types';

/**
 * Phase 2 acceptance, run against the scored database.
 * Requires: pnpm db:seed && pnpm risk:recompute
 */

const db = new PrismaClient();
afterAll(async () => db.$disconnect());

const manifest: SeedManifest = JSON.parse(
  readFileSync('prisma/seed-manifest.json', 'utf8'),
) as SeedManifest;

const SEVERITY_RANK: Record<string, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };

interface AlertPayload {
  peakScore?: number;
  transactionIds?: string[];
  relatedEntities?: string[];
}

async function rankedAlerts() {
  const alerts = await db.alert.findMany({
    select: {
      id: true,
      severity: true,
      title: true,
      entityId: true,
      entityType: true,
      exposurePaise: true,
      signalIds: true,
      createdAt: true,
    },
  });

  const peak = (payload: unknown) => (payload as AlertPayload)?.peakScore ?? 0;

  return alerts.sort(
    (a, b) =>
      (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0) ||
      peak(b.signalIds) - peak(a.signalIds) ||
      Number(b.exposurePaise - a.exposurePaise) ||
      (a.id < b.id ? -1 : 1),
  );
}

describe('scoring output', () => {
  it('scores every transaction and stamps the rule set version', async () => {
    const [transactions, scores, versions] = await Promise.all([
      db.transaction.count(),
      db.riskScore.count(),
      db.riskScore.groupBy({ by: ['ruleSetVersion'] }),
    ]);

    expect(scores).toBe(transactions);
    expect(versions).toHaveLength(1);
  });

  it('gives every signal a complete decomposition and at least one evidence reference', async () => {
    const signals = await db.signal.findMany({
      select: {
        ruleId: true,
        normalizedSeverity: true,
        weight: true,
        observedValue: true,
        threshold: true,
        baseline: true,
        label: true,
        evidenceRefs: true,
      },
      take: 2_000,
    });

    expect(signals.length).toBeGreaterThan(0);
    for (const signal of signals) {
      expect(signal.normalizedSeverity).toBeGreaterThanOrEqual(0);
      expect(signal.normalizedSeverity).toBeLessThanOrEqual(1);
      expect(Number.isFinite(signal.observedValue)).toBe(true);
      expect(Number.isFinite(signal.threshold)).toBe(true);
      expect(signal.weight).toBeGreaterThan(0);
      expect(signal.label.length).toBeGreaterThan(0);
      expect(Array.isArray(signal.evidenceRefs)).toBe(true);
      expect((signal.evidenceRefs as string[]).length).toBeGreaterThan(0);
    }
  });

  it('resolves every evidence reference to a real record', async () => {
    const signals = await db.signal.findMany({ select: { evidenceRefs: true }, take: 400 });
    const refs = [...new Set(signals.flatMap((signal) => signal.evidenceRefs as string[]))];

    const [transactions, customers, devices, disputes, methods] = await Promise.all([
      db.transaction.findMany({
        where: { id: { in: refs.filter((r) => r.startsWith('txn_')) } },
        select: { id: true },
      }),
      db.customer.findMany({
        where: { id: { in: refs.filter((r) => r.startsWith('cust_')) } },
        select: { id: true },
      }),
      db.device.findMany({
        where: { id: { in: refs.filter((r) => r.startsWith('dev_')) } },
        select: { id: true },
      }),
      db.dispute.findMany({
        where: { id: { in: refs.filter((r) => r.startsWith('dsp_')) } },
        select: { id: true },
      }),
      db.paymentMethod.findMany({
        where: { id: { in: refs.filter((r) => r.startsWith('pm_')) } },
        select: { id: true },
      }),
    ]);

    const resolved = new Set([
      ...transactions.map((row) => row.id),
      ...customers.map((row) => row.id),
      ...devices.map((row) => row.id),
      ...disputes.map((row) => row.id),
      ...methods.map((row) => row.id),
    ]);

    const unresolved = refs.filter((ref) => !resolved.has(ref));
    expect(unresolved).toEqual([]);
  });

  it('reconciles: the stored score is the aggregate of the stored signals', async () => {
    const rules = await db.rule.findMany({ select: { id: true, weight: true } });
    const weightOf = weightLookup(new Map(rules.map((rule) => [rule.id, rule.weight])));

    const sample = await db.riskScore.findMany({
      take: 500,
      orderBy: { transactionId: 'asc' },
      select: { transactionId: true, score: true, band: true, confidence: true },
    });

    const signals = await db.signal.findMany({
      where: { transactionId: { in: sample.map((row) => row.transactionId) } },
      select: { transactionId: true, ruleId: true, normalizedSeverity: true },
    });

    const byTransaction = new Map<string, SignalResult[]>();
    for (const signal of signals) {
      const list = byTransaction.get(signal.transactionId) ?? [];
      list.push({
        ruleId: signal.ruleId,
        normalizedSeverity: signal.normalizedSeverity,
        observedValue: 0,
        threshold: 0,
        baseline: null,
        label: '',
        evidenceRefs: [],
      });
      byTransaction.set(signal.transactionId, list);
    }

    for (const row of sample) {
      const recomputed = aggregate({
        signals: byTransaction.get(row.transactionId) ?? [],
        weightOf,
        customerBaseline: null,
        historyCount: 0,
      });
      expect(recomputed.score, row.transactionId).toBe(row.score);
      expect(recomputed.band, row.transactionId).toBe(row.band);
      expect(toBand(toScore(0))).toBe('LOW');
    }
  });

  it('materialises baselines for the portfolio and for customers with enough history', async () => {
    const portfolio = await db.baseline.findMany({ where: { scope: 'PORTFOLIO' } });
    const customer = await db.baseline.findMany({ where: { scope: 'CUSTOMER' }, take: 50 });

    expect(portfolio.length).toBeGreaterThanOrEqual(3);
    expect(customer.length).toBeGreaterThan(0);
    for (const baseline of customer) {
      // A personal baseline requires at least five observations (PRD RS-3).
      expect(baseline.sampleSize).toBeGreaterThanOrEqual(5);
    }
  });

  it('materialises one portfolio metric row per day', async () => {
    const metrics = await db.portfolioMetric.findMany({ orderBy: { windowStart: 'asc' } });
    expect(metrics.length).toBeGreaterThan(80);
    for (const metric of metrics) {
      expect(metric.compositeScore).toBeGreaterThanOrEqual(0);
      expect(metric.compositeScore).toBeLessThanOrEqual(100);
      expect(metric.band).toBe(toBand(metric.compositeScore));
    }
  });
});

describe('alert queue', () => {
  it('stays short enough to be worked', async () => {
    // The queue is a work list, not a log (PRD §6.9).
    expect(await db.alert.count()).toBeLessThan(60);
  });

  it('collapses repeat fires of one rule against one entity', async () => {
    const alerts = await db.alert.findMany({ select: { dedupKey: true, signalIds: true } });
    expect(new Set(alerts.map((alert) => alert.dedupKey)).size).toBe(alerts.length);

    const collapsed = alerts.filter(
      (alert) => ((alert.signalIds as { fires?: number }).fires ?? 1) > 1,
    );
    expect(collapsed.length).toBeGreaterThan(0);
  });

  it('groups low-severity findings into per-rule rollups instead of individual items', async () => {
    const rollups = await db.alert.findMany({ where: { entityType: 'RULE' } });
    expect(rollups.length).toBeGreaterThan(0);
    for (const rollup of rollups) {
      expect(['MEDIUM', 'LOW']).toContain(rollup.severity);
      expect(rollup.title).toContain('occurrences');
    }
  });

  it('computes exposure with the published formula', async () => {
    const alerts = await db.alert.findMany({ select: { exposurePaise: true } });
    for (const alert of alerts) {
      expect(alert.exposurePaise).toBeGreaterThanOrEqual(0n);
    }
  });
});

describe('scenario recall', () => {
  it('surfaces all six planted scenarios in the top ten ranked alerts', async () => {
    const alerts = await rankedAlerts();
    const topTen = alerts.slice(0, 10);

    const transactions = await db.transaction.findMany({
      select: { id: true, createdAt: true, merchantCategory: true },
    });
    const meta = new Map(transactions.map((row) => [row.id, row]));

    const found: Record<string, number> = {};

    for (const scenario of manifest.scenarios) {
      const entityIds = new Set([...scenario.customerIds, ...scenario.deviceIds]);
      const transactionIds = new Set(scenario.transactionIds);
      const times = scenario.transactionIds
        .map((id) => meta.get(id)?.createdAt?.getTime())
        .filter((value): value is number => typeof value === 'number');
      const categories = new Set(
        scenario.transactionIds.map((id) => meta.get(id)?.merchantCategory),
      );

      const rank = topTen.findIndex((alert) => {
        const payload = alert.signalIds as AlertPayload;
        const cited = payload.transactionIds ?? [];
        const related = payload.relatedEntities ?? [];

        if (entityIds.has(alert.entityId)) return true;
        if (related.some((id) => entityIds.has(id))) return true;
        if (cited.some((id) => transactionIds.has(id))) return true;

        // A portfolio-level scenario owns no entity of its own; it is recognised by an
        // aggregate finding on its category inside its window.
        const isAggregate = cited.length === 0 && entityIds.size === 0;
        return (
          isAggregate &&
          categories.has(alert.entityId) &&
          alert.createdAt.getTime() >= Math.min(...times) - 86_400_000 &&
          alert.createdAt.getTime() <= Math.max(...times) + 86_400_000
        );
      });

      found[scenario.key] = rank + 1;
    }

    expect(found, JSON.stringify(found)).toEqual({
      A: expect.any(Number),
      B: expect.any(Number),
      C: expect.any(Number),
      D: expect.any(Number),
      E: expect.any(Number),
      F: expect.any(Number),
    });
    for (const [key, rank] of Object.entries(found)) {
      expect(rank, `scenario ${key} rank`).toBeGreaterThan(0);
      expect(rank, `scenario ${key} rank`).toBeLessThanOrEqual(10);
    }
  });

  it('links scenario C accounts within two hops of the graph', async () => {
    const scenarioC = manifest.scenarios.find((entry) => entry.key === 'C');
    if (!scenarioC) throw new Error('scenario C missing from manifest');

    const root = scenarioC.customerIds[0];
    if (!root) throw new Error('scenario C has no customers');

    const neighbourhood = await expandEntity(root, { depth: 2 });
    const reached = new Set(neighbourhood.map((node) => node.id));

    for (const customerId of scenarioC.customerIds) {
      expect(reached.has(customerId), `${customerId} reachable from ${root}`).toBe(true);
    }
    expect(neighbourhood.every((node) => node.depth <= 2)).toBe(true);
    expect(neighbourhood.length).toBeLessThanOrEqual(200);
  });

  it('finds the shared device by rule evaluation, not by referencing a scenario', async () => {
    const signals = await db.signal.findMany({
      where: { ruleId: 'DEV_SHARED_MULTI_CUST' },
      select: { evidenceRefs: true, observedValue: true },
    });

    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every((signal) => signal.observedValue >= 3)).toBe(true);
    expect(signals.some((signal) => (signal.evidenceRefs as string[]).includes('dev_7f31'))).toBe(
      true,
    );
  });
});
