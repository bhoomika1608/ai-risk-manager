import Link from 'next/link';
import { Lock } from 'lucide-react';
import { formatIsoTitle, formatTimestamp, humaniseEnum } from '@/lib/format';
import type { EvidenceBundleView } from '@/types/cases';

/**
 * The frozen evidence a case was opened on (PRD §6.7).
 *
 * The hash is shown in full, not truncated behind a tooltip. It is the only thing that
 * lets a reviewer prove the bundle in front of them is the one the decision was taken
 * against, and a proof that is hidden by default is not doing its job.
 *
 * Nothing here is recomputed. Every figure is the stored one, which is why the panel says
 * so plainly rather than leaving a reader to assume it is live.
 */
export function EvidenceBundle({ bundle }: { bundle: EvidenceBundleView | null }) {
  if (!bundle) {
    return (
      <p className="text-body-sm text-fg-2">
        No evidence was captured for this case. That should not happen — every case is opened with a
        snapshot.
      </p>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-sm border border-line bg-sunken px-3 py-2">
        <span className="flex items-center gap-1.5 text-micro uppercase text-fg-3">
          <Lock className="size-3.5" aria-hidden />
          Snapshot
        </span>
        <time
          dateTime={bundle.createdAt}
          title={formatIsoTitle(new Date(bundle.createdAt))}
          className="text-body-sm text-fg-2"
        >
          {formatTimestamp(new Date(bundle.createdAt))}
        </time>
        <code className="break-all font-mono text-mono-sm text-fg-3">{bundle.hash}</code>
      </div>

      <p className="mt-2 text-body-sm text-fg-3">
        These figures are the ones captured when the case was opened. They do not change when the
        underlying data is rescored.
      </p>

      {bundle.metrics.length > 0 ? (
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
          {bundle.metrics.map((metric) => (
            <div key={metric.key}>
              <dt className="text-micro uppercase text-fg-3">{metric.label}</dt>
              <dd className="tabular text-body text-fg">{metric.display}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {bundle.signals.length > 0 ? (
        <section className="mt-4">
          <h3 className="text-micro uppercase text-fg-3">Rules that fired</h3>
          <ul className="mt-1 space-y-1">
            {bundle.signals.map((signal) => (
              <li key={`${signal.ruleId}-${signal.label}`} className="text-body-sm text-fg-2">
                <span className="font-mono text-mono-sm text-fg-3">{signal.ruleId}</span>{' '}
                {signal.ruleName} — {signal.label}{' '}
                <span className="tabular text-fg-3">
                  [observed {signal.observedValue}, threshold {signal.threshold}
                  {signal.baseline === null ? '' : `, baseline ${signal.baseline}`}]
                </span>
                {signal.fires > 1 ? (
                  <span className="tabular text-fg-3"> · fired on {signal.fires} payments</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {bundle.transactions.length > 0 ? (
        <section className="mt-4">
          <h3 className="text-micro uppercase text-fg-3">
            Payments ({bundle.transactions.length})
          </h3>
          <ul className="mt-1 space-y-0.5">
            {bundle.transactions.map((txn) => (
              <li key={txn.id} className="flex flex-wrap items-baseline gap-2 text-body-sm">
                <Link
                  href={`/transactions/${txn.id}`}
                  className="font-mono text-mono-sm text-primary underline underline-offset-2"
                >
                  {txn.id}
                </Link>
                <span className="tabular text-fg">{txn.amount}</span>
                <span className="text-fg-3">{humaniseEnum(txn.status)}</span>
                <time dateTime={txn.createdAt} className="text-fg-3">
                  {formatTimestamp(new Date(txn.createdAt))}
                </time>
                {txn.score === null ? null : (
                  <span className="tabular text-fg-3">score {txn.score}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {bundle.alerts.length > 0 ? (
        <section className="mt-4">
          <h3 className="text-micro uppercase text-fg-3">Alerts ({bundle.alerts.length})</h3>
          <ul className="mt-1 space-y-0.5">
            {bundle.alerts.map((alert) => (
              <li key={alert.id} className="text-body-sm">
                <Link
                  href={`/alerts/${alert.id}`}
                  className="text-primary underline underline-offset-2"
                >
                  {alert.title}
                </Link>{' '}
                <span className="text-fg-3">{humaniseEnum(alert.severity)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="mt-4 text-micro uppercase text-fg-3">
        {bundle.customerIds.length} accounts · {bundle.deviceIds.length} devices ·{' '}
        {bundle.window.label} window
      </p>
    </div>
  );
}
