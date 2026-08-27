import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isSubjectType, type SubjectType } from '@/types/investigation';
import { investigationSubjectExists } from '@/server/queries/investigation';
import { ArrowLeft, Search } from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent, CardEyebrow, CardHeader, CardTitle } from '@/components/primitives';
import { RiskBandBadge } from '@/components/risk/risk-band-badge';
import { getAlertDetail } from '@/server/queries/alerts';
import { PromoteToCase } from '@/components/case/promote-to-case';
import { currentActor } from '@/server/auth/guard';
import { roleSatisfies } from '@/lib/roles';
import { formatPaise } from '@/lib/money';
import { humaniseEnum } from '@/lib/format';
const band = { LOW: 'LOW', MEDIUM: 'ELEVATED', HIGH: 'HIGH', CRITICAL: 'CRITICAL' } as const;
export const metadata = { title: 'Alert · AI Risk Manager' };
export default async function AlertDetailPage({
  params,
}: {
  params: Promise<{ alertId: string }>;
}) {
  const { alertId } = await params;
  const [alert, actor] = await Promise.all([getAlertDetail(alertId), currentActor()]);
  if (!alert) notFound();
  const canPromote = actor !== null && roleSatisfies(actor.role, 'ANALYST');
  // The hand-off opens the investigation on the alert's own subject. A device alert is
  // about the device, not about one of the payments that happened to touch it; falling
  // back to a transaction would quietly change what the analyst is looking at.
  const candidate = investigationSubjectFor(alert);
  const investigationTarget =
    candidate && (await investigationSubjectExists(candidate.type, candidate.id))
      ? candidate
      : null;
  return (
    <div>
      <Link
        href="/alerts"
        className="mb-3 inline-flex items-center gap-1.5 text-body-sm text-fg-2 hover:text-fg"
      >
        <ArrowLeft className="size-4" aria-hidden />
        All alerts
      </Link>
      <PageHeader
        eyebrow="Alert"
        title={alert.title}
        description={`${humaniseEnum(alert.status)} · ${alert.entityType.toLowerCase()} ${alert.entityId}`}
        actions={
          <div className="flex items-center gap-3">
            <RiskBandBadge band={band[alert.severity]} />
            <span className="tabular text-h3 text-fg">
              {formatPaise(BigInt(alert.exposurePaise))}
            </span>
          </div>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-4">
          <Section eyebrow="What happened" title="Detected finding">
            <p className="text-body text-fg-2">
              {alert.title}. This queue item represents {alert.fires} deterministic rule fire
              {alert.fires === 1 ? '' : 's'} against the same operational subject.
            </p>
          </Section>
          <Section eyebrow="Why it matters" title="Potential exposure">
            <p className="text-body text-fg-2">
              Estimated exposure is {formatPaise(BigInt(alert.exposurePaise))}, calculated from
              eligible high- and critical-risk payments. Severity and ordering come from the
              persisted alert engine.
            </p>
            {alert.contributingFindings.length > 1 ? (
              <ul className="mt-3 list-disc space-y-1 pl-5 text-body-sm text-fg-2">
                {alert.contributingFindings.map((finding) => (
                  <li key={finding}>{finding}</li>
                ))}
              </ul>
            ) : null}
          </Section>
          <Section eyebrow="Evidence" title="Signals and records">
            {alert.signals.length ? (
              <ul className="divide-y divide-line-subtle">
                {alert.signals.map((signal) => (
                  <li key={signal.id} className="py-3">
                    <Link
                      href={`/transactions/${signal.transactionId}`}
                      className="text-body text-primary hover:underline"
                    >
                      {signal.ruleId} — {signal.label}
                    </Link>
                    <p className="mt-1 text-body-sm text-fg-2">
                      Observed {signal.observedValue.toFixed(2)} · threshold{' '}
                      {signal.threshold.toFixed(2)}
                      {signal.baseline !== null ? ` · baseline ${signal.baseline.toFixed(2)}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body text-fg-2">
                This aggregate alert has no transaction-level signals. Its evidence is the persisted
                anomaly finding.
              </p>
            )}
          </Section>
          <Section eyebrow="Recommended action" title="Open investigation">
            {investigationTarget ? (
              <Link
                href={`/investigations/${investigationTarget.type}/${investigationTarget.id}`}
                className="inline-flex h-9 items-center gap-2 rounded-sm bg-primary px-4 text-body font-medium text-primary-fg hover:bg-primary-hover"
              >
                <Search className="size-4" aria-hidden />
                Open investigation
              </Link>
            ) : (
              <p className="text-body text-fg-2">
                This alert summarises many findings rather than naming one subject. Open an
                individual finding to investigate it.
              </p>
            )}
            <p className="mt-2 text-body-sm text-fg-3">
              This opens the evidence behind the finding; it does not take action on any payment.
            </p>

            {investigationTarget ? (
              <div className="mt-4 border-t border-line-subtle pt-3">
                <p className="text-body-sm text-fg-2">
                  If this needs a decision on the record, open a case. The evidence is frozen at
                  that moment, and whoever decides is named against it.
                </p>
                <div className="mt-2">
                  <PromoteToCase
                    subjectType={investigationTarget.type}
                    subjectId={investigationTarget.id}
                    severity={alert.severity}
                    alertId={alert.id}
                    canPromote={canPromote}
                  />
                </div>
              </div>
            ) : null}
          </Section>
        </div>
        <Card>
          <CardHeader>
            <div>
              <CardEyebrow>Related entities</CardEyebrow>
              <CardTitle>Alert context</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <dl className="space-y-3 text-body-sm">
              <div>
                <dt className="text-fg-3">Subject</dt>
                <dd className="font-mono text-fg">{alert.entityId}</dd>
              </div>
              <div>
                <dt className="text-fg-3">Related entities</dt>
                <dd className="tabular text-fg">{alert.relatedEntityIds.length}</dd>
              </div>
              <div>
                <dt className="text-fg-3">Deduplicated fires</dt>
                <dd className="tabular text-fg">{alert.fires}</dd>
              </div>
              <div>
                <dt className="text-fg-3">Assignee</dt>
                <dd className="text-fg">{alert.assignee?.name ?? 'Unassigned'}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
function Section({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardEyebrow>{eyebrow}</CardEyebrow>
          <CardTitle>{title}</CardTitle>
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/**
 * Where "Open investigation" leads.
 *
 * Rollup and cohort alerts describe a set rather than one entity, so they have no single
 * subject to investigate and offer no hand-off rather than a misleading one.
 */
function investigationSubjectFor(alert: {
  entityType: string;
  entityId: string;
  transactionIds: string[];
}): { type: SubjectType; id: string } | null {
  if (isSubjectType(alert.entityType)) {
    return { type: alert.entityType, id: alert.entityId };
  }
  const transactionId = alert.transactionIds[0];
  return transactionId ? { type: 'TRANSACTION', id: transactionId } : null;
}
