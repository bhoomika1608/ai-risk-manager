'use client';

import { useActionState, useEffect, useState } from 'react';
import { FlaskConical, SlidersHorizontal } from 'lucide-react';
import { Button, FieldError } from '@/components/primitives';
import { updateRuleAction } from '@/server/actions/rules';
import { IDLE_ACTION_STATE } from '@/types/investigation';
import type { RuleDryRun, RuleListItem } from '@/types/rules';

/**
 * Tuning one rule (MANAGER only, PRD §6.9).
 *
 * The dry-run is the point of this control. A threshold change is a change to what the
 * whole product will flag, and the honest way to offer it is to show what it would have
 * done to the last seven days *before* it is saved. Nothing about the preview writes.
 *
 * The change note is required and is not a formality: it is the only thing that will tell
 * a future reader why the number is what it is.
 */
export function RuleEditor({ rule }: { rule: RuleListItem }) {
  const [state, action, pending] = useActionState(updateRuleAction, IDLE_ACTION_STATE);
  const [open, setOpen] = useState(false);
  const [weight, setWeight] = useState(String(rule.weight));
  const [enabled, setEnabled] = useState(rule.enabled);
  const [params, setParams] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(rule.params).map(([key, value]) => [key, String(value)])),
  );
  const [preview, setPreview] = useState<RuleDryRun | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      setPreview(null);
    }
  }, [state.ok]);

  const numericParams = Object.fromEntries(
    Object.entries(params).map(([key, value]) => [key, Number(value)]),
  );
  const paramsJson = JSON.stringify(numericParams);

  async function runDryRun() {
    setPreviewing(true);
    setPreviewError(null);
    try {
      const response = await fetch(`/api/rules/${rule.id}/dry-run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ params: numericParams, enabled }),
      });
      const body = await response.json();

      if (!response.ok) {
        setPreviewError(body?.error?.message ?? 'The preview could not be computed.');
        return;
      }
      setPreview(body.data as RuleDryRun);
    } catch {
      setPreviewError('The preview could not be computed.');
    } finally {
      setPreviewing(false);
    }
  }

  if (!open) {
    return (
      <Button variant="ghost" onClick={() => setOpen(true)}>
        <SlidersHorizontal className="size-4" aria-hidden />
        Tune this rule
      </Button>
    );
  }

  return (
    <form action={action}>
      <input type="hidden" name="ruleId" value={rule.id} />
      <input type="hidden" name="params" value={paramsJson} />

      <div className="flex flex-wrap items-end gap-4">
        <Field label="Weight" id={`${rule.id}-weight`}>
          <input
            id={`${rule.id}-weight`}
            name="weight"
            type="number"
            min={0}
            max={100}
            step={1}
            value={weight}
            onChange={(event) => setWeight(event.target.value)}
            className="w-24 rounded-sm border border-line bg-sunken px-2 py-1 text-body text-fg"
          />
        </Field>

        {Object.keys(rule.params).map((key) => (
          <Field key={key} label={key} id={`${rule.id}-${key}`}>
            <input
              id={`${rule.id}-${key}`}
              type="number"
              step="any"
              value={params[key] ?? ''}
              onChange={(event) => setParams({ ...params, [key]: event.target.value })}
              className="w-28 rounded-sm border border-line bg-sunken px-2 py-1 text-body text-fg"
            />
          </Field>
        ))}

        <label className="flex items-center gap-2 pb-1 text-body-sm text-fg-2">
          <input
            name="enabled"
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          Enabled
        </label>
      </div>

      <div className="mt-3">
        <label htmlFor={`${rule.id}-note`} className="text-micro uppercase text-fg-3">
          Why is this changing? (required)
        </label>
        <input
          id={`${rule.id}-note`}
          name="changeNote"
          maxLength={500}
          placeholder="What you observed that made this threshold wrong."
          className="mt-1 w-full rounded-sm border border-line bg-sunken px-2 py-1.5 text-body text-fg placeholder:text-fg-3"
        />
      </div>

      <FieldError>{state.error}</FieldError>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="secondary"
          disabled={previewing}
          onClick={() => void runDryRun()}
        >
          <FlaskConical className="size-4" aria-hidden />
          {previewing ? 'Computing…' : 'Dry run'}
        </Button>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? 'Saving…' : 'Save change'}
        </Button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-body-sm text-fg-3 hover:text-fg"
        >
          Cancel
        </button>
      </div>

      {previewError ? <p className="mt-2 text-body-sm text-warning">{previewError}</p> : null}

      {preview ? (
        <div className="mt-3 rounded-sm border border-line bg-sunken px-3 py-2">
          <p className="text-body-sm text-fg">
            This change would have fired{' '}
            <span className="tabular text-fg">{preview.proposedFires}</span> times in the last{' '}
            {preview.windowDays} days instead of{' '}
            <span className="tabular text-fg">{preview.currentFires}</span>.
          </p>
          <p className="mt-1 text-micro uppercase text-fg-3">
            {preview.transactionsEvaluated} payments re-evaluated in {preview.computedInMs}ms ·
            nothing was saved
          </p>
        </div>
      ) : null}

      <p className="mt-2 text-micro text-fg-3">
        Saving records a new version with your name and note. It does not rescore anything —
        existing scores stay as they were computed.
      </p>
    </form>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="block text-micro uppercase text-fg-3">
        {label}
      </label>
      <div className="mt-1">{children}</div>
    </div>
  );
}
