'use client';

import { useActionState, useState } from 'react';
import { FolderPlus } from 'lucide-react';
import { Button, FieldError } from '@/components/primitives';
import { promoteToCaseAction } from '@/server/actions/cases';
import { IDLE_ACTION_STATE } from '@/types/investigation';
import type { SubjectType } from '@/types/investigation';
import type { AlertSeverity } from '@/types';

/**
 * Promoting a subject to a case (PRD §6.7).
 *
 * The reason is required and typed by a person, not pre-filled from the alert title. A
 * case is a claim that something needs a human decision, and the analyst making that
 * claim should have to say why in their own words — it is the first line of the record a
 * reviewer will read.
 *
 * Opening a case freezes the evidence as it stands right now, and the button says so.
 */
export function PromoteToCase({
  subjectType,
  subjectId,
  severity,
  alertId,
  canPromote,
}: {
  subjectType: SubjectType;
  subjectId: string;
  severity: AlertSeverity;
  alertId?: string;
  canPromote: boolean;
}) {
  const [state, action, pending] = useActionState(promoteToCaseAction, IDLE_ACTION_STATE);
  const [open, setOpen] = useState(false);

  if (!canPromote) {
    return (
      <p className="text-body-sm text-fg-2">
        Your role cannot open cases. Contact a Risk Ops Manager.
      </p>
    );
  }

  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <FolderPlus className="size-4" aria-hidden />
        Promote to case
      </Button>
    );
  }

  return (
    <form action={action}>
      <input type="hidden" name="subjectType" value={subjectType} />
      <input type="hidden" name="subjectId" value={subjectId} />
      <input type="hidden" name="severity" value={severity} />
      {alertId ? <input type="hidden" name="alertId" value={alertId} /> : null}

      <label htmlFor="case-reason" className="text-micro uppercase text-fg-3">
        Why does this need a decision?
      </label>
      <textarea
        id="case-reason"
        name="reason"
        rows={3}
        minLength={10}
        maxLength={500}
        placeholder="What you saw, and what a reviewer needs to weigh."
        className="mt-1 w-full rounded-sm border border-line bg-sunken px-2 py-1.5 text-body text-fg placeholder:text-fg-3"
      />
      <FieldError>{state.error}</FieldError>

      <div className="mt-2 flex items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          <FolderPlus className="size-4" aria-hidden />
          {pending ? 'Opening…' : 'Open case and freeze evidence'}
        </Button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-body-sm text-fg-3 hover:text-fg"
        >
          Cancel
        </button>
      </div>

      <p className="mt-2 text-micro text-fg-3">
        The evidence as it stands now is snapshotted and hashed. It will not change when this
        subject is rescored.
      </p>
    </form>
  );
}
