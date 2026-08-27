import { z } from 'zod';
import { PageHeader } from '@/components/layout/page-header';
import { AiBrief } from '@/components/ai/ai-brief';
import { aiEnabled } from '@/server/queries/ai-status';
import { CompositeScorePanel } from '@/components/risk/composite-score-panel';
import { ExposureTile } from '@/components/risk/exposure-tile';
import { MetricTile } from '@/components/risk/metric-tile';
import { EmergingPatternCard } from '@/components/risk/emerging-pattern-card';
import { IncidentStrip } from '@/components/risk/incident-strip';
import { RiskTrendChart } from '@/components/charts/risk-trend-chart';
import { Card, CardContent, CardEyebrow, CardHeader, CardTitle } from '@/components/primitives';
import { formatCount, formatPercent } from '@/lib/format';
import { getPortfolioOverview } from '@/server/queries/portfolio';
import { getRiskNetwork } from '@/server/queries/network';
import { NetworkScene } from '@/components/three/network-scene';
export const metadata = { title: 'Overview · AI Risk Manager' };
const schema = z.object({ window: z.enum(['24h', '7d', '30d']).default('30d').catch('30d') });
export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = schema.parse(await searchParams);
  const [overview, network] = await Promise.all([
    getPortfolioOverview(params.window),
    getRiskNetwork(),
  ]);
  const windowQuery = `window=${params.window}`;
  return (
    <div>
      <PageHeader
        eyebrow="Operations"
        title="Executive overview"
        description="Your deterministic risk posture and the alerts that need attention now."
      />

      {/*
        The brief sits above the metrics but loads after them: the numbers below are
        computed and paint immediately, and the explanation layer streams into its own
        slot without the page waiting on it (NFR-7).
      */}
      <div className="mb-4">
        <AiBrief window={params.window} enabled={aiEnabled()} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-4">
          <CompositeScorePanel composite={overview.composite} window={params.window} />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:col-span-8 xl:grid-cols-4">
          <ExposureTile
            value={new Intl.NumberFormat('en-IN', {
              style: 'currency',
              currency: 'INR',
              maximumFractionDigits: 0,
            }).format(Number(BigInt(overview.metrics.exposurePaise) / 100n))}
          />
          <MetricTile
            label="Suspicious payments"
            value={formatCount(overview.metrics.suspiciousTransactions)}
            href={`/transactions?band=HIGH&${windowQuery}`}
          />
          <MetricTile
            label="High-risk customers"
            value={formatCount(overview.metrics.highRiskCustomers)}
            href={`/transactions?band=HIGH&${windowQuery}`}
          />
          <MetricTile
            label="Open critical alerts"
            value={formatCount(overview.metrics.openCriticalAlerts)}
            href={'/alerts?severity=CRITICAL&status=OPEN'}
          />
        </div>
        <Card className="xl:col-span-4">
          <CardHeader>
            <div>
              <CardEyebrow>Portfolio signals</CardEyebrow>
              <CardTitle>Rates in this window</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <dl className="space-y-3 text-body">
              <div className="flex justify-between gap-4">
                <dt className="text-fg-2">Chargeback-risk rate</dt>
                <dd className="tabular text-fg">
                  {formatPercent(overview.metrics.chargebackRiskRate * 100)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-fg-2">Payment-anomaly rate</dt>
                <dd className="tabular text-fg">
                  {formatPercent(overview.metrics.paymentAnomalyRate * 100)}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
        <Card className="xl:col-span-8">
          <CardHeader>
            <div>
              <CardEyebrow>30-day trend</CardEyebrow>
              <CardTitle>Portfolio risk score</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <RiskTrendChart trend={overview.trend} />
          </CardContent>
        </Card>
        {network.nodes.length > 0 ? (
          <Card className="xl:col-span-12">
            <CardHeader>
              <div>
                <CardEyebrow>Entity network</CardEyebrow>
                <CardTitle>How the flagged accounts connect</CardTitle>
              </div>
              <span className="text-body-sm text-fg-3">
                {network.nodes.length} entities · {network.links.length} links
              </span>
            </CardHeader>
            <CardContent>
              {/*
                Depth earns its place here specifically: the thing being drawn *is* a
                network, and flattening a cluster hides the density that makes it worth
                looking at. Every node is a stored entity and every colour is its computed
                band — this is a view of the data, not an illustration beside it.
              */}
              <NetworkScene
                network={network}
                height={340}
                spin={0.045}
                focusOffset={[0, 0.5, 7]}
                distance={24}
                navigable
              />
              <p className="mt-2 text-micro text-fg-3">
                Built from stored entity links and risk bands. Drag to turn it, scroll to move
                closer, hover to read an entity, click to open its investigation. The highlighted
                cluster carries the highest combined risk. Every entity here is also in the tables
                below, which is what a keyboard or a screen reader uses; idle rotation stops under
                reduced-motion settings.
              </p>
            </CardContent>
          </Card>
        ) : null}

        <Card className="xl:col-span-12">
          <CardHeader>
            <div>
              <CardEyebrow>Emerging patterns</CardEyebrow>
              <CardTitle>Clustered alerts needing review</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 divide-y divide-line-subtle md:grid-cols-3 md:divide-x md:divide-y-0">
              {overview.patterns.length ? (
                overview.patterns.map((pattern) => (
                  <EmergingPatternCard key={pattern.id} pattern={pattern} />
                ))
              ) : (
                <p className="text-body text-fg-2">No emerging patterns in this window.</p>
              )}
            </div>
          </CardContent>
        </Card>
        <Card className="xl:col-span-12">
          <CardHeader>
            <div>
              <CardEyebrow>Recent incidents</CardEyebrow>
              <CardTitle>Highest-priority open alerts</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <IncidentStrip incidents={overview.incidents} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
