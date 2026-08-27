import { rebuildEntityGraph } from '@/server/services/graph.service';
import { runScoring } from '@/server/services/scoring.service';
import { runAnomalyDetection } from '@/server/services/anomaly.service';
import { generateAlerts } from '@/server/services/alert.service';
import { materialisePortfolioMetrics } from '@/server/services/portfolio.service';
import { seedRuleTable } from '@/server/services/rule-config.service';

/**
 * Rescores the whole dataset from the current rule set (`pnpm risk:recompute`).
 *
 * Order matters: the graph feeds cluster signals into scoring, scoring feeds alerts, and
 * anomalies raise alerts of their own, so metrics are materialised last.
 *
 * Rescoring is an explicit action, never a side effect of a rule change (Rules.md §8.9).
 */
async function main(): Promise<void> {
  const started = performance.now();
  const report = (line: string) => process.stdout.write(`${line}\n`);

  report('');
  const rules = await seedRuleTable();
  report(`  rules            ${rules} definitions synchronised`);

  const graph = await rebuildEntityGraph();
  report(
    `  entity graph     ${graph.links} links, ${graph.clusters} clusters, largest ${graph.largestCluster}`,
  );

  const scoring = await runScoring();
  report(
    `  scoring          ${scoring.transactionsScored} transactions, ${scoring.signalsWritten} signals, ${scoring.scoredWithSignals} with at least one (${scoring.durationMs}ms)`,
  );

  const anomalies = await runAnomalyDetection();
  report(`  anomalies        ${anomalies.anomalies} (${anomalies.durationMs}ms)`);

  const alerts = await generateAlerts();
  report(
    `  alerts           ${alerts.alerts} (${alerts.fromSignals} from signals, ${alerts.fromAnomalies} from anomalies, ${alerts.collapsed} collapsed)`,
  );

  const metrics = await materialisePortfolioMetrics();
  report(`  portfolio        ${metrics.days} days, latest composite ${metrics.latestScore}`);

  report(`  total            ${((performance.now() - started) / 1000).toFixed(1)}s`);
  report('');
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    const { db } = await import('@/lib/db');
    await db.$disconnect();
  });
