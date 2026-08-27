'use client';

import { useActionState, useEffect, useRef } from 'react';
import { Button, FieldError } from '@/components/primitives';
import { formatIsoTitle, formatTimestamp } from '@/lib/format';
import { addNoteAction } from '@/server/actions/investigation';
import { IDLE_ACTION_STATE } from '@/types/investigation';
import type { InvestigationNote, SubjectType } from '@/types/investigation';

/**
 * Append-only analyst notes (PRD §6.5).
 *
 * There is no edit and no delete, here or in the service. A correction is another note,
 * which is what makes the thread usable as a record of what an analyst actually thought
 * at the time (Rules.md §16.7).
 */
export function NotesThread({
  subjectType,
  subjectId,
  notes,
  canWrite,
}: {
  subjectType: SubjectType;
  subjectId: string;
  notes: InvestigationNote[];
  canWrite: boolean;
}) {
  const [state, action, pending] = useActionState(addNoteAction, IDLE_ACTION_STATE);
  const formRef = useRef<HTMLFormElement>(null);

  // Clearing the textarea is a post-submit effect, not something to do while rendering.
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <div className="space-y-3">
      {notes.length === 0 ? (
        <p className="text-body-sm text-fg-3">
          No notes yet. What you write here cannot be edited or deleted afterwards.
        </p>
      ) : (
        <ul className="space-y-3">
          {notes.map((note) => (
            <li key={note.id} className="rounded-sm border border-line-subtle bg-sunken p-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-body-sm font-medium text-fg">{note.authorName}</span>
                <time
                  dateTime={note.createdAt}
                  title={formatIsoTitle(new Date(note.createdAt))}
                  className="text-micro uppercase text-fg-3"
                >
                  {formatTimestamp(new Date(note.createdAt))}
                </time>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-body text-fg-2">{note.body}</p>
            </li>
          ))}
        </ul>
      )}

      {canWrite ? (
        <form ref={formRef} action={action} className="space-y-2">
          <input type="hidden" name="subjectType" value={subjectType} />
          <input type="hidden" name="subjectId" value={subjectId} />

          <label htmlFor="note-body" className="sr-only">
            Add a note
          </label>
          <textarea
            id="note-body"
            name="body"
            rows={3}
            required
            minLength={3}
            placeholder="What did you check, and what did you find?"
            className="w-full rounded-sm border border-line bg-inset px-2.5 py-2 text-body text-fg placeholder:text-fg-3 hover:border-line-strong"
          />

          {state.error ? <FieldError>{state.error}</FieldError> : null}

          <Button type="submit" variant="secondary" disabled={pending}>
            {pending ? 'Adding…' : 'Add note'}
          </Button>
          <p className="text-micro uppercase text-fg-3">Notes are permanent</p>
        </form>
      ) : (
        <p className="rounded-sm border border-line-subtle bg-sunken px-3 py-2 text-body-sm text-fg-3">
          Your role can read this investigation but not add to it.
        </p>
      )}
    </div>
  );
}
