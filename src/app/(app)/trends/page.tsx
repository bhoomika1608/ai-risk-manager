import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent, CardEyebrow, CardHeader, CardTitle } from '@/components/primitives';
import { RiskTrendChart } from '@/components/charts/risk-trend-chart';
import { AnomalyBarChart } from '@/components/charts/anomaly-bar-chart';
import { DistributionChart } from '@/components/charts/distribution-chart';
import { GeoConcentration } from '@/components/charts/geo-concentration';
import { getTrends } from '@/server/queries/trends';
import { formatPaise } from '@/lib/money';

export const metadata = { title: 'Trends · AI Risk Manager' };

/**
 * Trends (PRD §6.10, Design.md §6).
 *
 * Exactly four charts, which is the documented maximum for the whole product. Each one
 * answers a question an operator would otherwise have to ask the database: is risk rising,
 * what kind of anomaly is firing, how is risk distributed, and where is it concentrated.
 * Every series is aggregated on the server from tables the scoring pass materialised.
 */
export default async function TrendsPage() {
  const trends = await getTrends();
  const latest = trends.series.at(-1);
  const first = trends.series.at(0);
  const delta = latest && first ? latest.compositeScore - first.compositeScore : 0;

  return (
    <div>
      <PageHeader
        eyebrow="Configuration"
        title="Trends"
        description={`The last ${trends.windowDays} days of portfolio history, aggregated from stored daily metrics and anomaly findings.`}
        actions={
          latest ? (
            <div className="text-right">
              <span className="tabular text-h3 text-fg">{latest.compositeScore}</span>
              <span className="ml-2 text-body-sm text-fg-3">
                {delta > 0 ? '+' : ''}
                {delta} over the window
              </span>
            </div>
          ) : null
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardEyebrow>Portfolio risk</CardEyebrow>
              <CardTitle>Composite score over {trends.windowDays} days</CardTitle>
            </div>
            {latest ? (
              <span className="text-body-sm text-fg-3">
                Exposure {formatPaise(BigInt(latest.exposurePaise))}
              </span>
            ) : null}
          </CardHeader>
          <CardContent>
            <RiskTrendChart
              trend={trends.series.map((point) => ({
                date: point.date,
                score: point.compositeScore,
              }))}
            />
            <p className="mt-2 text-micro text-fg-3">
              One point per day, from stored portfolio metrics. The dashed line is the High band
              boundary at 60.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardEyebrow>Anomalies</CardEyebrow>
              <CardTitle>By type and severity</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <AnomalyBarChart rows={trends.anomaliesByType} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardEyebrow>Distribution</CardEyebrow>
              <CardTitle>Scored payments by band</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <DistributionChart rows={trends.distribution} />
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardEyebrow>Geography</CardEyebrow>
              <CardTitle>Where risk concentrates</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <GeoConcentration rows={trends.geography} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
