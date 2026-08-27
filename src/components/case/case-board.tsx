import Link from 'next/link';
import { Badge } from '@/components/primitives';
import { humaniseEnum } from '@/lib/format';
import type { CaseBoardColumn, CaseListItem } from '@/types/cases';
import type { AlertSeverity } from '@/types';

/**
 * The case board (PRD §6.7, Design.md §14).
 *
 * Four fixed columns, oldest case first inside each. Newest-first would quietly bury the
 * case that has waited longest, which is the one most likely to need attention — a board
 * that hides its own backlog is worse than a list.
 *
 * Read-only: cases move by decision or by an explicit status change, never by dragging.
 * A consequential state change should cost more than a slip of the mouse.
 */

const SEVERITY_VARIANT: Record<AlertSeverity, 'low' | 'elevated' | 'high' | 'critical'> = {
  LOW: 'low',
  MEDIUM: 'elevated',
  HIGH: 'high',
  CRITICAL: 'critical',
};

export function CaseBoard({ columns }: { columns: CaseBoardColumn[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
      {columns.map((column) => (
        <section key={column.status} className="rounded-md border border-line bg-surface">
          <header className="flex items-center justify-between border-b border-line-subtle px-3 py-2">
            <h2 className="text-micro uppercase text-fg-3">{humaniseEnum(column.status)}</h2>
            <span className="tabular text-body-sm text-fg-3">{column.cases.length}</span>
          </header>

          <ul className="space-y-2 p-3">
            {column.cases.map((record) => (
              <li key={record.id}>
                <CaseCard record={record} />
              </li>
            ))}
            {column.cases.length === 0 ? (
              <li className="text-body-sm text-fg-3">Nothing here.</li>
            ) : null}
          </ul>
        </section>
      ))}
    </div>
  );
}

function CaseCard({ record }: { record: CaseListItem }) {
  return (
    <Link
      href={`/cases/${record.id}`}
      className="block rounded-sm border border-line bg-raised px-3 py-2 hover:border-line-strong"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-mono-sm text-fg">{record.id}</span>
        <Badge variant={SEVERITY_VARIANT[record.severity]} dot>
          {humaniseEnum(record.severity)}
        </Badge>
      </div>
      <p className="mt-1 line-clamp-2 text-body-sm text-fg-2">{record.reason}</p>
      <p className="mt-1 text-micro uppercase text-fg-3">
        {record.assignee?.name ?? 'Unassigned'} · {record.ageDays}d
        {record.decisionCount > 0 ? ` · ${record.decisionCount} decided` : ''}
      </p>
    </Link>
  );
}
