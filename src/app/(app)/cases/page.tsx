import { CaseBoard } from '@/components/case/case-board';
import { PageHeader } from '@/components/layout/page-header';
import { getCaseBoard } from '@/server/queries/cases';

export const metadata = { title: 'Cases · AI Risk Manager' };

/**
 * The case board (PRD §6.7).
 *
 * A case is what an alert becomes when someone decides it needs a decision on the record.
 * The board exists to answer one question at a glance — what is waiting on a human — so
 * it shows status and age and nothing else.
 */
export default async function CasesPage() {
  const columns = await getCaseBoard();
  const total = columns.reduce((sum, column) => sum + column.cases.length, 0);

  return (
    <div>
      <PageHeader
        eyebrow="Cases"
        title="Decisions on the record"
        description="Every case carries the evidence it was opened on, frozen at that moment, and the name of whoever decided it."
        actions={<span className="tabular text-body-sm text-fg-3">{total} open and resolved</span>}
      />

      {total === 0 ? (
        <p className="rounded-md border border-line bg-surface px-4 py-6 text-body-sm text-fg-2">
          No cases yet. Promote an alert or an investigation to open one.
        </p>
      ) : (
        <CaseBoard columns={columns} />
      )}
    </div>
  );
}
