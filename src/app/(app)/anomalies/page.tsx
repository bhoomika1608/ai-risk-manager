import { PageHeader } from '@/components/layout/page-header';
import { AnomalyFeed } from '@/components/anomaly/anomaly-feed';
import { AnomalyBarChart } from '@/components/charts/anomaly-bar-chart';
import { Card, CardContent, CardEyebrow, CardHeader, CardTitle } from '@/components/primitives';
import { getTrends, listAnomalies } from '@/server/queries/trends';

export const metadata = { title: 'Anomalies · AI Risk Manager' };

/**
 * The anomaly feed (PRD §6.10).
 *
 * Distinct from the alert queue: an alert is about one subject a rule fired on, an anomaly
 * is about a *series* moving away from its own baseline. Keeping them apart is what stops
 * the queue filling with portfolio-level observations nobody can action one at a time.
 */
export default async function AnomaliesPage() {
  const [items, trends] = await Promise.all([listAnomalies(), getTrends()]);

  return (
    <div>
      <PageHeader
        eyebrow="Investigation"
        title="Anomalies"
        description="Series that moved away from their own baseline, with the observation, the baseline it was measured against, and the distance between them."
        actions={<span className="tabular text-body-sm text-fg-3">{items.length} findings</span>}
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <AnomalyFeed items={items} />

        <Card>
          <CardHeader>
            <div>
              <CardEyebrow>By type</CardEyebrow>
              <CardTitle>What is firing</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <AnomalyBarChart rows={trends.anomaliesByType} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
