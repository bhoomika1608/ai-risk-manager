import Link from 'next/link';
import { Badge } from '@/components/primitives';
import { formatIsoTitle, formatTimestamp, humaniseEnum } from '@/lib/format';
import type { AnomalyFeedItem } from '@/types/trends';

/**
 * The anomaly feed (PRD §6.10).
 *
 * Every row states the observation, what it was measured against, and how far apart they
 * were. An anomaly presented without its baseline is just an assertion — the deviation is
 * the only part that lets a reader judge whether to care.
 *
 * Rows with a named subject link straight into the investigation workspace, because
 * noticing something and being unable to act on it is where feeds go to die.
 */

const VARIANT: Record<AnomalyFeedItem['classification'], 'low' | 'elevated' | 'high' | 'critical'> =
  {
    NORMAL: 'low',
    SUSPICIOUS: 'elevated',
    HIGH_RISK: 'high',
    CRITICAL: 'critical',
  };

export function AnomalyFeed({ items }: { items: AnomalyFeedItem[] }) {
  if (items.length === 0) {
    return (
      <p className="rounded-md border border-line bg-surface px-4 py-6 text-body-sm text-fg-2">
        No anomalies have been detected. The detectors run over the whole window, so this means the
        portfolio moved within its own baselines.
      </p>
    );
  }

  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.id} className="rounded-md border border-line bg-surface px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={VARIANT[item.classification]} dot>
              {humaniseEnum(item.classification)}
            </Badge>
            <span className="text-body text-fg">{humaniseEnum(item.type)}</span>
            {item.scope ? <Badge variant="rule">{item.scope}</Badge> : null}
            <time
              dateTime={item.windowStart}
              title={formatIsoTitle(new Date(item.windowStart))}
              className="ml-auto text-micro uppercase text-fg-3"
            >
              {formatTimestamp(new Date(item.windowStart))} —{' '}
              {formatTimestamp(new Date(item.windowEnd))}
            </time>
          </div>

          <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
            <Stat label="Observed">{format(item.observedValue)}</Stat>
            <Stat label="Baseline">{format(item.baseline)}</Stat>
            <Stat label="Deviation">
              {item.deviation > 0 ? '+' : ''}
              {format(item.deviation)}σ
            </Stat>
          </dl>

          {item.entityType && item.entityId ? (
            <p className="mt-2 text-body-sm">
              <Link
                href={`/investigations/${item.entityType}/${item.entityId}`}
                className="text-primary underline underline-offset-2"
              >
                Investigate {item.entityId}
              </Link>
            </p>
          ) : (
            <p className="mt-2 text-body-sm text-fg-3">
              Portfolio-wide finding — no single subject to open.
            </p>
          )}
        </li>
      ))}
    </ul>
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

function format(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}
