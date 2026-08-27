'use client';

import { useActionState, useEffect, useRef } from 'react';
import { FieldError } from '@/components/primitives';
import { formatIsoTitle, formatTimestamp } from '@/lib/format';
import { addCaseNoteAction } from '@/server/actions/cases';
import { IDLE_ACTION_STATE } from '@/types/investigation';
import type { CaseNoteRecord } from '@/types/cases';

/**
 * Case notes (PRD §6.7). Append-only, like every other record on a case: there is no edit
 * control because the service offers no edit, and a correction is another note.
 */
export function CaseNotes({
  caseId,
  notes,
  canWrite,
}: {
  caseId: string;
  notes: CaseNoteRecord[];
  canWrite: boolean;
}) {
  const [state, action, pending] = useActionState(addCaseNoteAction, IDLE_ACTION_STATE);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state.ok]);

  return (
    <div>
      {canWrite ? (
        <form ref={formRef} action={action} className="mb-3">
          <input type="hidden" name="caseId" value={caseId} />
          <label htmlFor="case-note" className="text-micro uppercase text-fg-3">
            Add a note
          </label>
          <textarea
            id="case-note"
            name="body"
            rows={3}
            maxLength={2_000}
            placeholder="What you checked, and what you found."
            className="mt-1 w-full rounded-sm border border-line bg-sunken px-2 py-1.5 text-body text-fg placeholder:text-fg-3"
          />
          <FieldError>{state.error}</FieldError>
          <button
            type="submit"
            disabled={pending}
            className="mt-2 rounded-sm border border-line bg-raised px-3 py-1.5 text-body-sm text-fg hover:border-line-strong disabled:opacity-50"
          >
            {pending ? 'Saving…' : 'Add note'}
          </button>
        </form>
      ) : null}

      {notes.length === 0 ? (
        <p className="text-body-sm text-fg-2">No notes yet.</p>
      ) : (
        <ol className="space-y-3">
          {notes.map((note) => (
            <li key={note.id}>
              <p className="whitespace-pre-wrap text-body-sm text-fg-2">{note.body}</p>
              <p className="text-micro uppercase text-fg-3">
                {note.author.name} ·{' '}
                <time dateTime={note.createdAt} title={formatIsoTitle(new Date(note.createdAt))}>
                  {formatTimestamp(new Date(note.createdAt))}
                </time>
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
