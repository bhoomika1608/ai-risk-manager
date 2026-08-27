import { cn } from '@/lib/utils';
import { Badge } from '@/components/primitives';
import { EvidenceChip } from './evidence-chip';
import type { SignalDetail } from '@/types/transactions';
import type { AlertSeverity } from '@/types';

/**
 * Design.md §14 — "the product's most important component".
 *
 * Left rule in the signal's severity colour, rule name, rule id, weight contribution,
 * the plain-English label, the observed/threshold/baseline triple, then evidence chips.
 * This layout is what makes the score inspectable rather than asserted, so it shows the
 * numbers the rule actually compared, not a summary of them.
 */

const RULE: Record<AlertSeverity, string> = {
  CRITICAL: 'bg-risk-critical',
  HIGH: 'bg-risk-high',
  MEDIUM: 'bg-risk-elevated',
  LOW: 'bg-risk-low',
};

function formatMeasure(value: number): string {
  if (Number.isInteger(value)) return value.toLocaleString('en-IN');
  if (Math.abs(value) < 1) return value.toFixed(3);
  return value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function SignalRow({ signal }: { signal: SignalDetail }) {
  return (
    <li className="relative border-b border-line-subtle py-3 pl-4 last:border-b-0">
      <span
        className={cn('absolute inset-y-3 left-0 w-0.75 rounded-full', RULE[signal.severity])}
        aria-hidden
      />

      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-h3 text-fg">{signal.ruleName}</h3>
          <p className="mt-0.5 text-body text-fg-2">{signal.label}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge variant="rule">{signal.ruleId}</Badge>
          <span className="text-body-sm text-fg tabular" title="Contribution to the raw score">
            +{signal.contribution.toFixed(1)}
          </span>
        </div>
      </div>

      <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-body-sm">
        <div className="flex gap-1.5">
          <dt className="text-fg-3">Observed</dt>
          <dd className="text-fg tabular">{formatMeasure(signal.observedValue)}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="text-fg-3">Threshold</dt>
          <dd className="text-fg-2 tabular">{formatMeasure(signal.threshold)}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="text-fg-3">Baseline</dt>
          <dd className="text-fg-2 tabular">
            {signal.baseline === null ? 'not applicable' : formatMeasure(signal.baseline)}
          </dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="text-fg-3">Weight</dt>
          <dd className="text-fg-2 tabular">
            {signal.weight} × {signal.normalizedSeverity.toFixed(2)}
          </dd>
        </div>
      </dl>

      {signal.evidenceRefs.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-micro uppercase text-fg-3">Evidence</span>
          {signal.evidenceRefs.slice(0, 8).map((reference) => (
            <EvidenceChip key={reference} reference={reference} />
          ))}
        </div>
      ) : null}
    </li>
  );
}

export function SignalList({ signals }: { signals: SignalDetail[] }) {
  if (signals.length === 0) {
    return (
      <div className="px-5 pb-5">
        <p className="text-body text-fg">No rules fired on this payment.</p>
        <p className="mt-1 text-body-sm text-fg-3">
          It scored zero because nothing in the rule set matched — not because it was not examined.
        </p>
      </div>
    );
  }

  return (
    <ul className="px-5 pb-2">
      {signals.map((signal) => (
        <SignalRow key={signal.id} signal={signal} />
      ))}
    </ul>
  );
}
