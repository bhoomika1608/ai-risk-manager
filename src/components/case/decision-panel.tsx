'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Check, Flag, TriangleAlert, X } from 'lucide-react';
import { FieldError } from '@/components/primitives';
import { formatIsoTitle, formatTimestamp, humaniseEnum } from '@/lib/format';
import { recordDecisionAction } from '@/server/actions/decisions';
import { IDLE_ACTION_STATE } from '@/types/investigation';
import {
  DECISION_ACTIONS,
  DECISION_LABELS,
  RATIONALE_MIN_LENGTH,
  requiresRationale,
} from '@/domain/case/workflow';
import type { DecisionAction, DecisionRecord } from '@/types/cases';
import type { Role } from '@/types';

/**
 * The decision bar (Design.md §16, Rules.md §14).
 *
 * Three properties this component exists to hold:
 *
 *  - **Nothing is auto-focused and nothing is the page's primary action.** All four
 *    options are equal-weight outlined buttons. A consequential decision must not be one
 *    stray Enter away.
 *  - **The action is chosen, then confirmed.** Clicking an option arms it and reveals the
 *    rationale field; a second, explicit click submits. One click never records anything.
 *  - **Recording is not executing.** The copy says so, because an operator who believes
 *    the system just blocked a customer will behave differently from one who knows it
 *    wrote a row.
 */

const ICONS: Record<DecisionAction, typeof Check> = {
  APPROVE: Check,
  REJECT: X,
  ESCALATE: TriangleAlert,
  MARK_FALSE_POSITIVE: Flag,
};

export function DecisionPanel({
  caseId,
  decisions,
  canDecide,
  role,
  recommendationId,
}: {
  caseId: string;
  decisions: DecisionRecord[];
  canDecide: boolean;
  role: Role;
  recommendationId?: string;
}) {
  const [state, action, pending] = useActionState(recordDecisionAction, IDLE_ACTION_STATE);
  const [armed, setArmed] = useState<DecisionAction | null>(null);
  const [rationale, setRationale] = useState('');
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) {
      setArmed(null);
      setRationale('');
      formRef.current?.reset();
    }
  }, [state.ok]);

  const needsRationale = armed !== null && requiresRationale(armed);
  const rationaleTooShort = needsRationale && rationale.trim().length < RATIONALE_MIN_LENGTH;

  return (
    <section className="rounded-md border border-line bg-surface">
      {/* The hard divider: above it is analysis, below it is a person's accountability. */}
      <div className="h-0.5 bg-line-strong" aria-hidden />

      <div className="px-5 py-4">
        <h2 className="text-micro uppercase text-fg-3">Decision</h2>

        {!canDecide ? (
          <p className="mt-2 text-body-sm text-fg-2">
            Your role ({humaniseEnum(role)}) cannot record decisions. Contact a Risk Ops Manager.
          </p>
        ) : (
          <form ref={formRef} action={action} className="mt-2">
            <input type="hidden" name="caseId" value={caseId} />
            <input type="hidden" name="action" value={armed ?? ''} />
            {recommendationId ? (
              <input type="hidden" name="aiRecommendationId" value={recommendationId} />
            ) : null}

            <div className="flex flex-wrap gap-2">
              {DECISION_ACTIONS.map((option) => {
                const Icon = ICONS[option];
                const active = armed === option;
                return (
                  <button
                    key={option}
                    type="button"
                    disabled={pending}
                    aria-pressed={active}
                    onClick={() => setArmed(active ? null : option)}
                    className={`inline-flex min-w-[9rem] flex-1 items-center justify-center gap-1.5 rounded-sm border px-3 py-2 text-body-sm disabled:opacity-50 ${
                      active
                        ? 'border-line-strong bg-raised text-fg'
                        : 'border-line text-fg-2 hover:border-line-strong hover:text-fg'
                    }`}
                  >
                    <Icon className="size-4" aria-hidden />
                    {DECISION_LABELS[option]}
                  </button>
                );
              })}
            </div>

            {armed ? (
              <div className="mt-3">
                <label htmlFor="rationale" className="text-micro uppercase text-fg-3">
                  Rationale {needsRationale ? '(required)' : '(optional)'}
                </label>
                <textarea
                  id="rationale"
                  name="rationale"
                  value={rationale}
                  onChange={(event) => setRationale(event.target.value)}
                  rows={3}
                  maxLength={2_000}
                  placeholder={
                    needsRationale
                      ? 'Why does the evidence not support this? A reviewer will read this.'
                      : 'Anything a reviewer should know.'
                  }
                  className="mt-1 w-full rounded-sm border border-line bg-sunken px-2 py-1.5 text-body text-fg placeholder:text-fg-3"
                />

                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={pending || rationaleTooShort}
                    className="rounded-sm border border-line-strong bg-raised px-3 py-2 text-body-sm text-fg hover:border-line-strong disabled:opacity-50"
                  >
                    {pending
                      ? 'Recording…'
                      : `Record ${DECISION_LABELS[armed].toLowerCase()} in my name`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setArmed(null)}
                    className="text-body-sm text-fg-3 hover:text-fg"
                  >
                    Cancel
                  </button>
                  {rationaleTooShort ? (
                    <span className="text-body-sm text-fg-3">
                      At least {RATIONALE_MIN_LENGTH} characters.
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}

            <FieldError>{state.error}</FieldError>

            <p className="mt-2 text-micro text-fg-3">
              Recording a decision writes it to the audit trail under your name. It does not block,
              refund or hold anything — carrying it out stays a separate, human act.
            </p>
          </form>
        )}

        {decisions.length > 0 ? (
          <div className="mt-4 border-t border-line-subtle pt-3">
            <h3 className="text-micro uppercase text-fg-3">Decisions on this case</h3>
            <ol className="mt-1 space-y-2">
              {decisions.map((decision) => (
                <li key={decision.id}>
                  <p className="text-body-sm text-fg">
                    {DECISION_LABELS[decision.action]}
                    <span className="text-fg-2">
                      {' '}
                      · {decision.actor.name} ({humaniseEnum(decision.actor.role)})
                    </span>
                    {decision.superseded ? (
                      <span className="ml-1.5 rounded-xs border border-line px-1.5 py-0.5 text-micro uppercase text-fg-3">
                        Superseded
                      </span>
                    ) : null}
                  </p>
                  {decision.rationale ? (
                    <p className="text-body-sm text-fg-2">{decision.rationale}</p>
                  ) : null}
                  <time
                    dateTime={decision.createdAt}
                    title={formatIsoTitle(new Date(decision.createdAt))}
                    className="text-micro uppercase text-fg-3"
                  >
                    {formatTimestamp(new Date(decision.createdAt))}
                  </time>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-micro text-fg-3">
              Decisions are never edited or deleted. A correction is a new decision, and both stay
              on the record.
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
