import Link from 'next/link';
import { Badge } from '@/components/primitives';
import { formatIsoTitle, formatTimestamp, humaniseEnum } from '@/lib/format';
import type { CaseDetail } from '@/types/cases';
import type { AlertSeverity } from '@/types';

/**
 * The case identity strip (Design.md §14).
 *
 * The case number is the first thing shown and is monospaced, because it is the handle
 * people will read out to each other. Status and resolution are separate: a case can be
 * resolved several different ways, and collapsing them into one chip loses the outcome.
 */

const SEVERITY_VARIANT: Record<AlertSeverity, 'low' | 'elevated' | 'high' | 'critical'> = {
  LOW: 'low',
  MEDIUM: 'elevated',
  HIGH: 'high',
  CRITICAL: 'critical',
};

export function CaseHeader({ record }: { record: CaseDetail }) {
  return (
    <header className="border-b border-line pb-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-mono text-fg">{record.id}</span>
        <Badge variant={SEVERITY_VARIANT[record.severity]} dot>
          {humaniseEnum(record.severity)}
        </Badge>
        <Badge variant="status">{humaniseEnum(record.status)}</Badge>
        {record.resolution ? (
          <Badge variant="status">{humaniseEnum(record.resolution)}</Badge>
        ) : null}
      </div>

      <p className="mt-2 max-w-[80ch] text-body text-fg">{record.reason}</p>

      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-body-sm">
        <Field label="Subject">
          <Link
            href={`/investigations/${record.subjectType}/${record.subjectId}`}
            className="font-mono text-mono-sm text-primary underline underline-offset-2"
          >
            {record.subjectId}
          </Link>
        </Field>
        <Field label="Opened by">{record.createdBy.name}</Field>
        <Field label="Opened">
          <time
            dateTime={record.createdAt}
            title={formatIsoTitle(new Date(record.createdAt))}
            className="text-fg"
          >
            {formatTimestamp(new Date(record.createdAt))}
          </time>
        </Field>
        <Field label="Age">
          <span className="tabular text-fg">
            {record.ageDays} {record.ageDays === 1 ? 'day' : 'days'}
          </span>
        </Field>
        <Field label="Assignee">{record.assignee?.name ?? 'Unassigned'}</Field>
        {record.alertId ? (
          <Field label="From alert">
            <Link
              href={`/alerts/${record.alertId}`}
              className="text-primary underline underline-offset-2"
            >
              {record.alertId}
            </Link>
          </Field>
        ) : null}
      </dl>
    </header>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-micro uppercase text-fg-3">{label}</dt>
      <dd className="text-fg">{children}</dd>
    </div>
  );
}
