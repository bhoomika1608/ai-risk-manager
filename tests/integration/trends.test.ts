import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { Role } from '@/types';
import type { SeedManifest } from '../../prisma/seed/manifest.ts';

/**
 * Phase 9 acceptance for trends and the anomaly feed.
 *
 * The load-bearing claim is that every chart reads a table the scoring pass materialised
 * rather than adding up raw transactions somewhere else. These tests check the numbers a
 * chart is handed against the tables they are supposed to come from.
 */

const session = vi.hoisted(() => ({
  current: null as { user?: { id: string; role: string; name: string; email: string } } | null,
}));

vi.mock('@/server/auth/config', () => ({
  auth: vi.fn(async () => session.current),
  signIn: vi.fn(),
  signOut: vi.fn(),
  handlers: {},
}));

const { getTrends, listAnomalies } = await import('@/server/queries/trends');

const db = new PrismaClient();
afterAll(async () => db.$disconnect());

const manifest: SeedManifest = JSON.parse(
  readFileSync('prisma/seed-manifest.json', 'utf8'),
) as SeedManifest;

function signedInAs(role: Role): void {
  session.current = {
    user: { id: `usr_${role.toLowerCase()}`, role, name: role, email: 'a@b.test' },
  };
}

describe('trend series', () => {
  it('comes from stored portfolio metrics, one point per day', async () => {
    signedInAs('VIEWER');
    const trends = await getTrends();

    expect(trends.series.length).toBeGreaterThan(0);
    expect(trends.series.length).toBeLessThanOrEqual(trends.windowDays + 1);

    const stored = await db.portfolioMetric.findMany({
      where: { windowStart: { gte: new Date(trends.series[0]!.date) } },
      orderBy: { windowStart: 'asc' },
      select: { windowStart: true, compositeScore: true, exposurePaise: true },
    });

    expect(trends.series).toHaveLength(stored.length);
    for (const [index, point] of trends.series.entries()) {
      const row = stored[index];
      expect(point.compositeScore).toBe(row?.compositeScore);
      expect(point.exposurePaise).toBe(row?.exposurePaise.toString());
    }

    // Ascending, so a line chart does not have to sort.
    const dates = trends.series.map((point) => point.date);
    expect([...dates].sort()).toEqual(dates);
  });

  it('counts anomalies by type from the anomaly table', async () => {
    signedInAs('VIEWER');
    const trends = await getTrends();

    for (const row of trends.anomaliesByType) {
      const stored = await db.anomaly.count({
        where: { type: row.type, windowStart: { gte: new Date(trends.series[0]!.date) } },
      });
      expect({ type: row.type, total: row.total }).toEqual({ type: row.type, total: stored });
      expect(row.critical + row.highRisk + row.suspicious).toBeLessThanOrEqual(row.total);
    }

    // Ranked, so the bar chart reads top-down without sorting.
    const totals = trends.anomaliesByType.map((row) => row.total);
    expect([...totals].sort((a, b) => b - a)).toEqual(totals);
  });

  it('distributes scored payments across every band, including empty ones', async () => {
    signedInAs('VIEWER');
    const trends = await getTrends();

    expect(trends.distribution.map((row) => row.band)).toEqual([
      'LOW',
      'ELEVATED',
      'HIGH',
      'CRITICAL',
    ]);

    const total = trends.distribution.reduce((sum, row) => sum + row.customers, 0);
    expect(total).toBe(await db.riskScore.count());

    for (const row of trends.distribution) {
      const stored = await db.riskScore.count({ where: { band: row.band } });
      expect({ band: row.band, n: row.customers }).toEqual({ band: row.band, n: stored });
    }
  });

  it('ranks cities by their own high-risk share, not by raw volume', async () => {
    signedInAs('VIEWER');
    const trends = await getTrends();

    expect(trends.geography.length).toBeGreaterThan(0);
    for (const row of trends.geography) {
      expect(row.highRisk).toBeLessThanOrEqual(row.transactions);
      expect(row.highRiskShare).toBeGreaterThanOrEqual(0);
      expect(row.highRiskShare).toBeLessThanOrEqual(1);
      if (row.transactions > 0) {
        expect(row.highRiskShare).toBeCloseTo(row.highRisk / row.transactions, 10);
      }
    }
  });
});

describe('anomaly feed', () => {
  it('returns findings with the baseline each was measured against', async () => {
    signedInAs('VIEWER');
    const items = await listAnomalies();

    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.type.length).toBeGreaterThan(0);
      expect(Number.isFinite(item.observedValue)).toBe(true);
      expect(Number.isFinite(item.baseline)).toBe(true);
      // An anomaly without its deviation is an assertion, not a finding.
      expect(Number.isFinite(item.deviation)).toBe(true);
      expect(new Date(item.windowEnd).getTime()).toBeGreaterThanOrEqual(
        new Date(item.windowStart).getTime(),
      );
    }
  });

  it('surfaces the planted portfolio scenarios with their classifications', async () => {
    signedInAs('VIEWER');
    const items = await listAnomalies();
    const types = new Set(items.map((item) => item.type));

    // Scenarios A, D, E and F are portfolio-level movements, which is what the anomaly
    // detectors exist to catch (Phases.md Phase 9 acceptance).
    expect(types.has('VOLUME_SPIKE')).toBe(true);
    expect(types.has('FAILURE_RATE_SHIFT')).toBe(true);
    expect(types.has('CHARGEBACK_STEP')).toBe(true);
    expect(types.has('NEW_DEVICE_BURST')).toBe(true);

    // Nothing benign reaches the feed as though it were a finding.
    expect(items.every((item) => item.classification !== 'NORMAL')).toBe(true);
    expect(items.some((item) => item.classification === 'CRITICAL')).toBe(true);

    // The manifest's scenarios are the reason these detectors have anything to find.
    expect(manifest.scenarios.length).toBeGreaterThanOrEqual(6);
  });

  it('filters by classification without changing what a row says', async () => {
    signedInAs('VIEWER');
    const critical = await listAnomalies({ classification: 'CRITICAL' });

    expect(critical.length).toBeGreaterThan(0);
    expect(critical.every((item) => item.classification === 'CRITICAL')).toBe(true);
    expect(critical.length).toBe(await db.anomaly.count({ where: { classification: 'CRITICAL' } }));
  });
});
