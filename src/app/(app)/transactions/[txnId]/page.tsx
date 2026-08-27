import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import {
  Card,
  CardContent,
  CardEyebrow,
  CardHeader,
  CardTitle,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/primitives';
import { PageHeader } from '@/components/layout/page-header';
import { RiskScoreGauge } from '@/components/risk/risk-score-gauge';
import { ConfidenceMeter } from '@/components/risk/confidence-meter';
import { SignalList } from '@/components/risk/signal-row';
import { getTransactionDetail } from '@/server/queries/transactions';
import { formatPaise } from '@/lib/money';
import { formatIsoTitle, formatTimestamp, humaniseEnum, truncateId } from '@/lib/format';
import { SATURATION_CONSTANT } from '@/domain/risk-engine/score';
import { AiExplanation } from '@/components/ai/ai-explanation';
import { aiEnabled } from '@/server/queries/ai-status';

export const metadata = { title: 'Transaction · AI Risk Manager' };

export default async function TransactionDetailPage({
  params,
}: {
  params: Promise<{ txnId: string }>;
}) {
  const { txnId } = await params;
  const transaction = await getTransactionDetail(txnId);
  if (!transaction) notFound();

  const createdAt = new Date(transaction.createdAt);

  return (
    <div>
      <Link
        href="/transactions"
        className="mb-3 inline-flex items-center gap-1.5 text-body-sm text-fg-2 hover:text-fg"
      >
        <ArrowLeft className="size-4" aria-hidden />
        All transactions
      </Link>

      <PageHeader
        eyebrow="Transaction"
        title={formatPaise(BigInt(transaction.amountPaise))}
        description={`${humaniseEnum(transaction.status)} · ${humaniseEnum(transaction.merchantCategory)} · ${transaction.geoCity}, ${transaction.geoCountry}`}
        actions={
          <span className="font-mono text-mono-sm text-fg-3" title={transaction.id}>
            {transaction.id}
          </span>
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Risk score</CardEyebrow>
                <CardTitle>Computed by the rules engine</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              {transaction.risk ? (
                <>
                  <RiskScoreGauge score={transaction.risk.score} band={transaction.risk.band} />

                  <dl className="mt-5 space-y-2 border-t border-line-subtle pt-4 text-body-sm">
                    <Row label="Confidence">
                      <ConfidenceMeter confidence={transaction.risk.confidence} />
                    </Row>
                    <Row label="Signals fired">
                      <span className="tabular">{transaction.signals.length}</span>
                    </Row>
                    <Row label="Raw score">
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="cursor-help tabular underline decoration-dotted underline-offset-2">
                              {transaction.risk.rawScore.toFixed(1)}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>
                            Sum of weight × severity across every fired signal. The score is
                            round(100 × (1 − e^(−raw / {SATURATION_CONSTANT}))).
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </Row>
                    <Row label="Rule set">
                      <span className="font-mono text-mono-sm">
                        {transaction.risk.ruleSetVersion}
                      </span>
                    </Row>
                    <Row label="Computed">
                      <span title={formatIsoTitle(new Date(transaction.risk.computedAt))}>
                        {formatTimestamp(new Date(transaction.risk.computedAt))}
                      </span>
                    </Row>
                  </dl>
                </>
              ) : (
                <p className="text-body text-fg-2">
                  This payment has not been scored yet. Run the risk engine to score it.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Context</CardEyebrow>
                <CardTitle>Payment details</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <dl className="space-y-2 text-body-sm">
                <Row label="Placed">
                  <span title={formatIsoTitle(createdAt)}>{formatTimestamp(createdAt)}</span>
                </Row>
                <Row label="Attempt">
                  <span className="tabular">{transaction.attemptNumber}</span>
                </Row>
                <Row label="Method">
                  {humaniseEnum(transaction.paymentMethod.type)}
                  {transaction.paymentMethod.last4 ? ` ····${transaction.paymentMethod.last4}` : ''}
                </Row>
                {transaction.paymentMethod.issuer ? (
                  <Row label="Issuer">{transaction.paymentMethod.issuer}</Row>
                ) : null}
                {transaction.paymentMethod.binCountry ? (
                  <Row label="Issued in">{transaction.paymentMethod.binCountry}</Row>
                ) : null}
                <Row label="Network">
                  <span className="font-mono text-mono-sm">{transaction.ipSubnet}</span>
                </Row>
              </dl>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Decomposition</CardEyebrow>
                <CardTitle>Why this payment scored what it did</CardTitle>
              </div>
              <span className="text-body-sm text-fg-3">
                {transaction.signals.length} of 14 rules fired
              </span>
            </CardHeader>
            <SignalList signals={transaction.signals} />
          </Card>

          {/* Beneath the decomposition, never in place of it. */}
          <AiExplanation transactionId={transaction.id} enabled={aiEnabled()} />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <div>
                  <CardEyebrow>Customer</CardEyebrow>
                  <CardTitle title={transaction.customer.id}>
                    {truncateId(transaction.customer.id)}
                  </CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <dl className="space-y-2 text-body-sm">
                  <Row label="Contact">{transaction.customer.emailMasked}</Row>
                  <Row label="Home">
                    {transaction.customer.city}, {transaction.customer.country}
                  </Row>
                  <Row label="Segment">{humaniseEnum(transaction.customer.segment)}</Row>
                  <Row label="Tenure">
                    <span className="tabular">{transaction.customer.tenureDays} days</span>
                  </Row>
                  <Row label="Payments">
                    <span className="tabular">{transaction.customer.transactionCount}</span>
                  </Row>
                  <Row label="Disputes">
                    <span className="tabular">{transaction.customer.disputeCount}</span>
                  </Row>
                </dl>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div>
                  <CardEyebrow>Device</CardEyebrow>
                  <CardTitle title={transaction.device?.id ?? undefined}>
                    {transaction.device ? transaction.device.id : 'None recorded'}
                  </CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                {transaction.device ? (
                  <dl className="space-y-2 text-body-sm">
                    <Row label="Type">{humaniseEnum(transaction.device.type)}</Row>
                    <Row label="Platform">{transaction.device.os}</Row>
                    <Row label="Client">{transaction.device.browser}</Row>
                    <Row label="First seen">
                      <span title={formatIsoTitle(new Date(transaction.device.firstSeenAt))}>
                        {formatTimestamp(new Date(transaction.device.firstSeenAt))}
                      </span>
                    </Row>
                  </dl>
                ) : (
                  <p className="text-body-sm text-fg-2">
                    This payment carried no device fingerprint, so device rules could not be
                    evaluated against it.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          {transaction.disputes.length > 0 ? (
            <Card>
              <CardHeader>
                <div>
                  <CardEyebrow>Disputes</CardEyebrow>
                  <CardTitle>Chargebacks against this payment</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-body-sm">
                  {transaction.disputes.map((dispute) => (
                    <li key={dispute.id} className="flex items-center justify-between gap-4">
                      <span className="font-mono text-mono-sm text-fg-2">{dispute.id}</span>
                      <span className="text-fg">{humaniseEnum(dispute.reasonCode)}</span>
                      <span className="text-fg-3">
                        {formatTimestamp(new Date(dispute.openedAt))}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-fg-3">{label}</dt>
      <dd className="text-right text-fg">{children}</dd>
    </div>
  );
}
