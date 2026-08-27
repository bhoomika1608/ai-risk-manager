import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Card, CardContent, CardEyebrow, CardHeader, CardTitle } from '@/components/primitives';
import { CaseHeader } from '@/components/case/case-header';
import { EvidenceBundle } from '@/components/case/evidence-bundle';
import { DecisionSection } from '@/components/case/decision-section';
import { AuditTrail } from '@/components/case/audit-trail';
import { CaseNotes } from '@/components/case/case-notes';
import { getCase } from '@/server/queries/cases';
import { currentActor } from '@/server/auth/guard';
import { aiEnabled } from '@/server/queries/ai-status';
import { roleSatisfies } from '@/lib/roles';

export const metadata = { title: 'Case · AI Risk Manager' };

/**
 * A single case (PRD §6.7, Design.md §14).
 *
 * The page is laid out in the order the work happens: what was frozen as evidence, what
 * the machine suggests, then — below a hard divider — what the human decides, and finally
 * the record of everything that has already been done. The divider is a required design
 * element, not decoration (Design.md §16): it is where the machine's output ends and a
 * person's accountability begins.
 */
export default async function CasePage({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await params;
  const [record, actor] = await Promise.all([getCase(caseId), currentActor()]);
  if (!record) notFound();

  const canDecide = actor !== null && roleSatisfies(actor.role, 'ANALYST');

  return (
    <div>
      <Link
        href="/cases"
        className="mb-3 inline-flex items-center gap-1.5 text-body-sm text-fg-2 hover:text-fg"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Back to cases
      </Link>

      <CaseHeader record={record} />

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Evidence</CardEyebrow>
                <CardTitle>Frozen when this case was opened</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <EvidenceBundle bundle={record.bundle} />
            </CardContent>
          </Card>

          <DecisionSection
            caseId={record.id}
            decisions={record.decisions}
            canDecide={canDecide}
            role={actor?.role ?? 'VIEWER'}
            aiEnabled={aiEnabled()}
          />
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>History</CardEyebrow>
                <CardTitle>Everything that happened here</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <AuditTrail events={record.events} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardEyebrow>Case notes</CardEyebrow>
                <CardTitle>Append-only record</CardTitle>
              </div>
              <span className="text-body-sm text-fg-3">{record.notes.length}</span>
            </CardHeader>
            <CardContent>
              <CaseNotes caseId={record.id} notes={record.notes} canWrite={canDecide} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
