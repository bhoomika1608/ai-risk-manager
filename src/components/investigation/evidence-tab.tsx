import { Badge } from '@/components/primitives';
import { EvidenceChip } from '@/components/risk/evidence-chip';
import { humaniseEnum } from '@/lib/format';
import type { EvidenceRecord } from '@/types/investigation';

/**
 * Every record the engine cited on this subject (Design.md §12, "Evidence panel").
 *
 * An unresolvable reference is shown as unresolved rather than dropped. This tab exists
 * so an analyst can check the engine's claims, which means it has to be capable of
 * showing one that fails.
 */
export function EvidenceTab({ records }: { records: EvidenceRecord[] }) {
  if (records.length === 0) {
    return (
      <div className="px-5 py-8 text-center">
        <p className="text-body text-fg">No evidence has been cited for this subject.</p>
        <p className="mt-1 text-body-sm text-fg-3">
          Evidence appears once a rule fires and names the records behind it.
        </p>
      </div>
    );
  }

  const unresolved = records.filter((record) => !record.resolved).length;

  return (
    <div className="px-5 pb-5">
      <p className="mb-3 text-body-sm text-fg-2">
        {records.length} cited {records.length === 1 ? 'record' : 'records'}
        {unresolved > 0 ? (
          <span className="ml-2 text-warning">{unresolved} did not resolve</span>
        ) : (
          <span className="ml-2 text-fg-3">all resolve to stored rows</span>
        )}
      </p>

      <ul className="divide-y divide-line-subtle rounded-sm border border-line bg-sunken">
        {records.map((record) => (
          <li
            key={record.reference}
            className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2"
          >
            <EvidenceChip reference={record.reference} />
            <Badge variant="status">{humaniseEnum(record.kind)}</Badge>
            <span
              className={record.resolved ? 'text-body-sm text-fg-2' : 'text-body-sm text-warning'}
            >
              {record.summary}
            </span>
            <span className="ml-auto flex flex-wrap gap-1">
              {record.citedBy.map((ruleId) => (
                <Badge key={ruleId} variant="rule">
                  {ruleId}
                </Badge>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
