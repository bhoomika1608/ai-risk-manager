import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import {
  Card,
  CardContent,
  CardEyebrow,
  CardHeader,
  CardTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/primitives';
import { PageHeader } from '@/components/layout/page-header';
import { RiskScoreGauge } from '@/components/risk/risk-score-gauge';
import { ConfidenceMeter } from '@/components/risk/confidence-meter';
import { SignalsPanel } from '@/components/investigation/signals-panel';
import { Timeline, TimelineLegend } from '@/components/investigation/timeline';
import { RelatedTransactions } from '@/components/investigation/related-transactions';
import { EntityGraph } from '@/components/investigation/entity-graph';
import { EvidenceTab } from '@/components/investigation/evidence-tab';
import { NotesThread } from '@/components/investigation/notes-thread';
import { StatusControl } from '@/components/investigation/status-control';
import { getInvestigationWorkspace } from '@/server/queries/investigation';
import { currentActor } from '@/server/auth/guard';
import { nextStatuses } from '@/domain/investigation/workflow';
import { roleSatisfies } from '@/lib/roles';
import { RULES } from '@/domain/risk-engine/registry';
import { formatPaise } from '@/lib/money';
import { formatIsoTitle, formatTimestamp, humaniseEnum } from '@/lib/format';
import { isSubjectType } from '@/types/investigation';
import type { AlertSeverity } from '@/types';
import { aiEnabled } from '@/server/queries/ai-status';
import { AiInvestigation, CopilotPanel } from '@/components/ai';
import { PromoteToCase } from '@/components/case/promote-to-case';

export const metadata = { title: 'Investigation · AI Risk Manager' };

/**
 * The investigation workspace (PRD §6.5, Design.md §4).
 *
 * Three panes: subject and signals on the left, the evidence tabs in the centre, and the
 * analyst's own working state on the right. The copilot sits at the foot of that rail,
 * below the status and notes it is meant to support — it answers questions about the
 * evidence and cannot act, so it belongs beside the analyst's work rather than above it.
 */
export default async function InvestigationPage({
  params,
}: {
  params: Promise<{ subjectType: string; subjectId: string }>;
}) {
  const { subjectType, subjectId } = await params;
  if (!isSubjectType(subjectType)) notFound();

  const [workspace, actor] = await Promise.all([
    getInvestigationWorkspace(subjectType, subjectId),
    currentActor(),
  ]);
  const copilotEnabled = aiEnabled();
  if (!workspace) notFound();

  const canWrite = actor !== null && roleSatisfies(actor.role, 'ANALYST');
  // A case inherits the severity of the worst alert already raised on this subject, and
  // MEDIUM where none has been — the case's own severity is not a new judgement.
  const caseSeverity = worstSeverity(workspace.alerts.map((alert) => alert.severity));
  const { subject, stats } = workspace;

  return (
    <div>
      <Link
        href="/alerts"
        className="mb-3 inline-flex items-center gap-1.5 text-body-sm text-fg-2 hover:text-fg"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Back to alerts
      </Link>

      <PageHeader
        eyebrow={`Investigation · ${humaniseEnum(subject.type)}`}
        title={subject.title}
        description={subject.subtitle}
        actions={
          <span className="font-mono text-mono-sm text-fg-3" title={subject.id}>
            {subject.id}
          </span>
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[300px_minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Subject</CardEyebrow>
                <CardTitle>Risk posture</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              {subject.score !== null && subject.band !== null ? (
                <>
                  <RiskScoreGauge score={subject.score} band={subject.band} />
                  {subject.confidence !== null ? (
                    <div className="mt-4 flex items-center justify-between border-t border-line-subtle pt-3 text-body-sm">
                      <span className="text-fg-3">Confidence</span>
                      <ConfidenceMeter confidence={subject.confidence} />
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="text-body-sm text-fg-2">
                  This subject has no score of its own. Its payments are scored individually and
                  appear on the timeline.
                </p>
              )}

              <dl className="mt-4 space-y-2 border-t border-line-subtle pt-3 text-body-sm">
                <Row label="Payments">
                  <span className="tabular">{stats.transactionCount}</span>
                </Row>
                <Row label="Declined">
                  <span className="tabular">{stats.failedCount}</span>
                </Row>
                <Row label="Disputes">
                  <span className="tabular">{stats.disputeCount}</span>
                </Row>
                <Row label="Total value">{formatPaise(BigInt(stats.totalPaise))}</Row>
                {stats.firstSeen ? (
                  <Row label="First seen">
                    <span title={formatIsoTitle(new Date(stats.firstSeen))}>
                      {formatTimestamp(new Date(stats.firstSeen))}
                    </span>
                  </Row>
                ) : null}
              </dl>

              {subject.customerId && subject.type !== 'CUSTOMER' ? (
                <Link
                  href={`/customers/${subject.customerId}`}
                  className="mt-3 inline-block text-body-sm text-primary underline underline-offset-2"
                >
                  View customer profile
                </Link>
              ) : null}
            </CardContent>
          </Card>

          {workspace.alerts.length > 0 ? (
            <Card>
              <CardHeader>
                <div>
                  <CardEyebrow>Alerts</CardEyebrow>
                  <CardTitle>Why this is being looked at</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2">
                  {workspace.alerts.map((alert) => (
                    <li key={alert.id}>
                      <Link
                        href={`/alerts/${alert.id}`}
                        className="text-body-sm text-fg hover:underline underline-offset-2"
                      >
                        {alert.title}
                      </Link>
                      <p className="text-micro uppercase text-fg-3">
                        {humaniseEnum(alert.severity)} ·{' '}
                        {formatTimestamp(new Date(alert.createdAt))}
                      </p>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Signals</CardEyebrow>
                <CardTitle>Why it scored what it did</CardTitle>
              </div>
              <span className="text-body-sm text-fg-3">
                {workspace.signals.length} of {RULES.length}
              </span>
            </CardHeader>
            <SignalsPanel signals={workspace.signals} total={RULES.length} />
          </Card>
        </div>

        <Card>
          <CardHeader>
            <div>
              <CardEyebrow>Evidence</CardEyebrow>
              <CardTitle>What happened, and what it connects to</CardTitle>
            </div>
          </CardHeader>
          <div className="px-5">
            <Tabs defaultValue="timeline">
              <TabsList>
                <TabsTrigger value="timeline">Timeline</TabsTrigger>
                <TabsTrigger value="related">Related ({workspace.related.length})</TabsTrigger>
                <TabsTrigger value="graph">
                  Graph ({Math.max(0, workspace.graph.length - 1)})
                </TabsTrigger>
                <TabsTrigger value="evidence">Evidence ({workspace.evidence.length})</TabsTrigger>
              </TabsList>

              <TabsContent value="timeline" className="-mx-5">
                <div className="px-5 pb-1">
                  <TimelineLegend events={workspace.timeline} />
                </div>
                <Timeline events={workspace.timeline} />
              </TabsContent>

              <TabsContent value="related" className="-mx-5">
                <RelatedTransactions rows={workspace.related} />
              </TabsContent>

              <TabsContent value="graph" className="-mx-5">
                <EntityGraph nodes={workspace.graph} />
              </TabsContent>

              <TabsContent value="evidence" className="-mx-5">
                <EvidenceTab records={workspace.evidence} />
              </TabsContent>
            </Tabs>
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Workflow</CardEyebrow>
                <CardTitle>Investigation status</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <StatusControl
                subjectType={subject.type}
                subjectId={subject.id}
                record={workspace.record}
                allowed={nextStatuses(workspace.record?.status ?? 'NEW')}
                canWrite={canWrite}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Case</CardEyebrow>
                <CardTitle>Take this to a decision</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <PromoteToCase
                subjectType={subject.type}
                subjectId={subject.id}
                severity={caseSeverity}
                canPromote={canWrite}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Analyst notes</CardEyebrow>
                <CardTitle>Append-only record</CardTitle>
              </div>
              <span className="text-body-sm text-fg-3">{workspace.notes.length}</span>
            </CardHeader>
            <CardContent>
              <NotesThread
                subjectType={subject.type}
                subjectId={subject.id}
                notes={workspace.notes}
                canWrite={canWrite}
              />
            </CardContent>
          </Card>

          <AiInvestigation
            subjectType={subject.type}
            subjectId={subject.id}
            enabled={copilotEnabled}
            canUse={canWrite}
          />

          <CopilotPanel
            subjectType={subject.type}
            subjectId={subject.id}
            enabled={copilotEnabled}
            canUse={canWrite}
          />
        </div>
      </div>
    </div>
  );
}

const SEVERITY_ORDER = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;

function worstSeverity(severities: string[]): AlertSeverity {
  let worst: AlertSeverity = 'MEDIUM';
  for (const severity of severities) {
    const candidate = SEVERITY_ORDER.find((entry) => entry === severity);
    if (candidate && SEVERITY_ORDER.indexOf(candidate) > SEVERITY_ORDER.indexOf(worst)) {
      worst = candidate;
    }
  }
  return worst;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-fg-3">{label}</dt>
      <dd className="text-right text-fg">{children}</dd>
    </div>
  );
}
