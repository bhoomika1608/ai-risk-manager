'use client';

import { useActionState, useState } from 'react';
import { Badge, Button, FieldError } from '@/components/primitives';
import { humaniseEnum } from '@/lib/format';
import { setStatusAction } from '@/server/actions/investigation';
import { IDLE_ACTION_STATE } from '@/types/investigation';
import type {
  InvestigationRecord,
  InvestigationResolution,
  InvestigationStatus,
  SubjectType,
} from '@/types/investigation';

/**
 * The investigation status workflow (PRD §6.5).
 *
 * Only transitions the service permits are offered, and the service checks again on the
 * way in — the buttons are a convenience, never the gate. Resolving requires an outcome,
 * because "resolved" without saying how is not a record of anything.
 */

const RESOLUTIONS: InvestigationResolution[] = ['CONFIRMED_FRAUD', 'FALSE_POSITIVE', 'NO_ACTION'];

const STATUS_VARIANT: Record<InvestigationStatus, 'status' | 'warning'> = {
  NEW: 'status',
  INVESTIGATING: 'warning',
  PENDING_DECISION: 'warning',
  RESOLVED: 'status',
};

export function StatusControl({
  subjectType,
  subjectId,
  record,
  allowed,
  canWrite,
}: {
  subjectType: SubjectType;
  subjectId: string;
  record: InvestigationRecord | null;
  allowed: readonly InvestigationStatus[];
  canWrite: boolean;
}) {
  const [state, action, pending] = useActionState(setStatusAction, IDLE_ACTION_STATE);
  const [target, setTarget] = useState<InvestigationStatus | null>(null);

  const current: InvestigationStatus = record?.status ?? 'NEW';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-body-sm text-fg-3">Status</span>
        <Badge variant={STATUS_VARIANT[current]}>{humaniseEnum(current)}</Badge>
      </div>

      {record?.resolution ? (
        <div className="flex items-center justify-between gap-3">
          <span className="text-body-sm text-fg-3">Resolution</span>
          <span className="text-body-sm text-fg">{humaniseEnum(record.resolution)}</span>
        </div>
      ) : null}

      {record ? (
        <p className="text-micro uppercase text-fg-3">
          Opened by {record.openedByName ?? 'unknown'}
        </p>
      ) : (
        <p className="text-body-sm text-fg-3">No one has started work on this subject yet.</p>
      )}

      {!canWrite ? (
        <p className="rounded-sm border border-line-subtle bg-sunken px-3 py-2 text-body-sm text-fg-3">
          Your role can read this investigation but not change its status.
        </p>
      ) : (
        <form action={action} className="space-y-2 border-t border-line-subtle pt-3">
          <input type="hidden" name="subjectType" value={subjectType} />
          <input type="hidden" name="subjectId" value={subjectId} />

          <p className="text-micro uppercase text-fg-3">Move to</p>
          <div className="flex flex-wrap gap-1.5">
            {allowed.map((status) => (
              <Button
                key={status}
                type="submit"
                name="status"
                value={status}
                variant={target === status ? 'primary' : 'secondary'}
                disabled={pending || (status === 'RESOLVED' && target !== 'RESOLVED')}
                onClick={() => setTarget(status)}
              >
                {humaniseEnum(status)}
              </Button>
            ))}
          </div>

          {allowed.includes('RESOLVED') ? (
            <div className="pt-1">
              <label htmlFor="resolution" className="mb-1 block text-label text-fg-2">
                Resolution (required to resolve)
              </label>
              <select
                id="resolution"
                name="resolution"
                defaultValue=""
                onChange={(event) => setTarget(event.target.value ? 'RESOLVED' : null)}
                className="h-8 w-full rounded-sm border border-line bg-inset px-2 text-body text-fg"
              >
                <option value="">Not resolved</option>
                {RESOLUTIONS.map((resolution) => (
                  <option key={resolution} value={resolution}>
                    {humaniseEnum(resolution)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {state.error ? <FieldError>{state.error}</FieldError> : null}
        </form>
      )}
    </div>
  );
}
