import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Search } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardEyebrow,
  CardHeader,
  CardTitle,
} from '@/components/primitives';
import { PageHeader } from '@/components/layout/page-header';
import { RiskScoreGauge, RiskScoreCell } from '@/components/risk/risk-score-gauge';
import { ConfidenceMeter } from '@/components/risk/confidence-meter';
import { EntityGraph } from '@/components/investigation/entity-graph';
import { getCustomerProfile } from '@/server/queries/customers';
import { formatPaise, formatPaiseCompact } from '@/lib/money';
import { formatIsoTitle, formatTimestamp, humaniseEnum, truncateId } from '@/lib/format';

export const metadata = { title: 'Customer · AI Risk Manager' };

/**
 * The customer risk profile (PRD §6.4). Identity, lifetime and recent behaviour, spend
 * shape, known devices and locations, the trailing score trend, and the accounts linked
 * to this one — all read from stored records.
 */
export default async function CustomerProfilePage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const { customerId } = await params;
  const profile = await getCustomerProfile(customerId);
  if (!profile) notFound();

  const peakTrend = Math.max(1, ...profile.scoreTrend.map((point) => point.score));

  return (
    <div>
      <Link
        href="/customers"
        className="mb-3 inline-flex items-center gap-1.5 text-body-sm text-fg-2 hover:text-fg"
      >
        <ArrowLeft className="size-4" aria-hidden />
        All customers
      </Link>

      <PageHeader
        eyebrow="Customer"
        title={profile.id}
        description={`${profile.emailMasked} · ${profile.city}, ${profile.country} · ${humaniseEnum(profile.segment)} · ${profile.tenureDays} days old`}
        actions={
          <Button variant="primary" asChild>
            <Link href={`/investigations/CUSTOMER/${profile.id}`}>
              <Search className="size-4" aria-hidden />
              Open investigation
            </Link>
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Risk</CardEyebrow>
                <CardTitle>Customer score</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              {profile.risk ? (
                <>
                  <RiskScoreGauge score={profile.risk.score} band={profile.risk.band} />
                  <dl className="mt-4 space-y-2 border-t border-line-subtle pt-3 text-body-sm">
                    <Row label="Confidence">
                      <ConfidenceMeter confidence={profile.risk.confidence} />
                    </Row>
                    <Row label="Computed">
                      <span title={formatIsoTitle(new Date(profile.risk.computedAt))}>
                        {formatTimestamp(new Date(profile.risk.computedAt))}
                      </span>
                    </Row>
                  </dl>
                </>
              ) : (
                <p className="text-body-sm text-fg-2">
                  This customer has not been scored yet. Run the risk engine to score them.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Lifetime</CardEyebrow>
                <CardTitle>All activity</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <dl className="space-y-2 text-body-sm">
                <Row label="Payments">
                  <span className="tabular">{profile.lifetime.transactionCount}</span>
                </Row>
                <Row label="Total value">{formatPaise(BigInt(profile.lifetime.totalPaise))}</Row>
                <Row label="Declined">
                  <span className="tabular">{profile.lifetime.failedCount}</span>
                </Row>
                <Row label="Disputes">
                  <span className="tabular">{profile.lifetime.disputeCount}</span>
                </Row>
                <Row label="Refunds">
                  <span className="tabular">{profile.lifetime.refundCount}</span>
                </Row>
                {profile.lifetime.firstSeen ? (
                  <Row label="First payment">
                    {formatTimestamp(new Date(profile.lifetime.firstSeen))}
                  </Row>
                ) : null}
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Last 30 days</CardEyebrow>
                <CardTitle>Recent behaviour</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <dl className="space-y-2 text-body-sm">
                <Row label="Payments">
                  <span className="tabular">{profile.last30Days.transactionCount}</span>
                </Row>
                <Row label="Value">{formatPaise(BigInt(profile.last30Days.totalPaise))}</Row>
                <Row label="Average">{formatPaise(BigInt(profile.last30Days.averagePaise))}</Row>
                <Row label="Declined">
                  <span className="tabular">{profile.last30Days.failedCount}</span>
                </Row>
              </dl>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          {profile.openAlerts.length > 0 ? (
            <Card>
              <CardHeader>
                <div>
                  <CardEyebrow>Open alerts</CardEyebrow>
                  <CardTitle>Findings naming this customer</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2">
                  {profile.openAlerts.map((alert) => (
                    <li key={alert.id} className="flex items-center justify-between gap-3">
                      <Link
                        href={`/alerts/${alert.id}`}
                        className="text-body-sm text-fg hover:underline underline-offset-2"
                      >
                        {alert.title}
                      </Link>
                      <Badge variant="status">{humaniseEnum(alert.severity)}</Badge>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <div>
                  <CardEyebrow>Spend shape</CardEyebrow>
                  <CardTitle>Distribution of payment values</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                {profile.spendDistribution.length === 0 ? (
                  <p className="text-body-sm text-fg-3">No payments to distribute.</p>
                ) : (
                  <ul className="space-y-2">
                    {profile.spendDistribution.map((bucket) => (
                      <li key={bucket.label}>
                        <div className="flex items-baseline justify-between text-body-sm">
                          <span className="text-fg-2">{bucket.label}</span>
                          <span className="text-fg-3 tabular">{bucket.count}</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-line-subtle">
                          <div
                            className="h-1.5 rounded-full bg-primary"
                            style={{ width: `${Math.round(bucket.share * 100)}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div>
                  <CardEyebrow>Locations</CardEyebrow>
                  <CardTitle>Where they pay from</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1.5 text-body-sm">
                  {profile.knownGeos.slice(0, 8).map((geo) => (
                    <li key={`${geo.city}-${geo.country}`} className="flex justify-between gap-3">
                      <span className="text-fg-2">
                        {geo.city}
                        <span className="ml-1 text-fg-3">{geo.country}</span>
                      </span>
                      <span className="text-fg-3 tabular">{geo.count}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Devices</CardEyebrow>
                <CardTitle>Known devices</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              {profile.knownDevices.length === 0 ? (
                <p className="text-body-sm text-fg-3">
                  No payment from this customer carried a device fingerprint.
                </p>
              ) : (
                <ul className="space-y-2 text-body-sm">
                  {profile.knownDevices.map((device) => (
                    <li key={device.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-mono text-mono-sm text-fg">{device.id}</span>
                      <span className="text-fg-2">
                        {humaniseEnum(device.type)} · {device.os}
                      </span>
                      <span className="text-fg-3">{device.count} payments</span>
                      {device.sharedWith > 1 ? (
                        <Badge variant={device.sharedWith >= 3 ? 'critical' : 'warning'} dot>
                          Shared with {device.sharedWith} accounts
                        </Badge>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Risk trend</CardEyebrow>
                <CardTitle>Highest daily score, last 30 days</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              {profile.scoreTrend.length === 0 ? (
                <p className="text-body-sm text-fg-3">No payments in the last 30 days.</p>
              ) : (
                <div
                  className="flex h-24 items-end gap-1"
                  role="img"
                  aria-label="Daily peak risk score"
                >
                  {profile.scoreTrend.map((point) => (
                    <div
                      key={point.day}
                      title={`${point.day}: peak score ${point.score} across ${point.transactions} payments`}
                      className="flex-1 rounded-xs bg-primary-200"
                      style={{ height: `${Math.max(4, (point.score / peakTrend) * 100)}%` }}
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Linked accounts</CardEyebrow>
                <CardTitle>Connected within two hops</CardTitle>
              </div>
            </CardHeader>
            <EntityGraph
              nodes={[
                {
                  id: profile.id,
                  depth: 0,
                  linkType: null,
                  strength: null,
                  viaId: null,
                  isSubject: true,
                },
                ...profile.linkedCustomers.map((linked) => ({
                  id: linked.id,
                  depth: linked.depth,
                  linkType: linked.linkType,
                  strength: null,
                  viaId: linked.viaId,
                  isSubject: false,
                })),
              ]}
            />
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Recent payments</CardEyebrow>
                <CardTitle>Most recent activity</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-line-subtle">
                {profile.recentTransactions.map((transaction) => (
                  <li key={transaction.id} className="flex items-center justify-between gap-3 py-2">
                    <Link
                      href={`/transactions/${transaction.id}`}
                      className="font-mono text-mono-sm text-fg hover:underline underline-offset-2"
                    >
                      {truncateId(transaction.id)}
                    </Link>
                    <span className="text-body-sm text-fg-3">
                      {formatTimestamp(new Date(transaction.createdAt))}
                    </span>
                    <span className="text-body-sm text-fg-2">
                      {humaniseEnum(transaction.merchantCategory)} · {transaction.geoCity}
                    </span>
                    <Badge variant="status">{humaniseEnum(transaction.status)}</Badge>
                    <RiskScoreCell score={transaction.score} band={transaction.band} />
                    <span className="text-body-sm text-fg tabular">
                      {formatPaiseCompact(BigInt(transaction.amountPaise))}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-fg-3">{label}</dt>
      <dd className="text-right text-fg">{children}</dd>
    </div>
  );
}
