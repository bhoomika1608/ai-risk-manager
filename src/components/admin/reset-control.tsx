'use client';

import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/primitives';
import type { DemoResetResult } from '@/types/admin';

/**
 * The demo reset control (PRD §6.12).
 *
 * Two clicks, and the second one is labelled with what it will actually do — the same
 * pattern as the decision bar, for the same reason. This is the only destructive control
 * in the product, so it is the last one that should be a single click.
 *
 * The counts are shown *before* the confirmation, because "erase 4 cases and 12 decisions"
 * is a materially different decision from "erase nothing".
 */
export function ResetControl({
  summary,
}: {
  summary: {
    cases: number;
    decisions: number;
    investigations: number;
    generations: number;
    tunedRules: number;
    auditEntries: number;
  };
}) {
  const [armed, setArmed] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<DemoResetResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reset() {
    setRunning(true);
    setError(null);
    try {
      const response = await fetch('/api/admin/reset', { method: 'POST' });
      const body = await response.json();

      if (!response.ok) {
        setError(body?.error?.message ?? 'The reset could not be completed.');
        return;
      }
      setResult(body.data as DemoResetResult);
      setArmed(false);
    } catch {
      setError('The reset could not be completed.');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div>
      <dl className="flex flex-wrap gap-x-6 gap-y-2">
        <Stat label="Cases">{summary.cases}</Stat>
        <Stat label="Decisions">{summary.decisions}</Stat>
        <Stat label="Investigations">{summary.investigations}</Stat>
        <Stat label="AI generations">{summary.generations}</Stat>
        <Stat label="Tuned rules">{summary.tunedRules}</Stat>
        <Stat label="Audit entries">{summary.auditEntries}</Stat>
      </dl>

      <div className="mt-4">
        {armed ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="danger" disabled={running} onClick={() => void reset()}>
              <RotateCcw className="size-4" aria-hidden />
              {running
                ? 'Resetting…'
                : `Erase ${summary.cases} cases, ${summary.decisions} decisions and ${summary.auditEntries} audit entries`}
            </Button>
            <button
              type="button"
              onClick={() => setArmed(false)}
              className="text-body-sm text-fg-3 hover:text-fg"
            >
              Cancel
            </button>
          </div>
        ) : (
          <Button variant="secondary" onClick={() => setArmed(true)}>
            <RotateCcw className="size-4" aria-hidden />
            Reset demo state
          </Button>
        )}
      </div>

      {error ? <p className="mt-3 text-body-sm text-warning">{error}</p> : null}

      {result ? (
        <p className="mt-3 rounded-sm border border-line bg-sunken px-3 py-2 text-body-sm text-fg-2">
          Reset in <span className="tabular text-fg">{result.durationMs}ms</span>. Removed{' '}
          {result.casesRemoved} cases, {result.decisionsRemoved} decisions,{' '}
          {result.investigationsRemoved} investigations and {result.generationsRemoved} cached
          generations; restored {result.rulesRestored} rules and reopened {result.alertsReopened}{' '}
          alerts. Reload a page to see the restored state.
        </p>
      ) : null}
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-micro uppercase text-fg-3">{label}</dt>
      <dd className="tabular text-body text-fg">{children}</dd>
    </div>
  );
}
