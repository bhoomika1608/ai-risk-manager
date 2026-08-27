import Link from 'next/link';
import {
  AlertTriangle,
  Activity,
  CreditCard,
  RotateCcw,
  Smartphone,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatIsoTitle, formatTimestamp } from '@/lib/format';
import { RiskBandBadge } from '@/components/risk/risk-band-badge';
import type { TimelineEvent, TimelineKind } from '@/types/investigation';

/**
 * The subject's history in order (PRD §6.5).
 *
 * Events the risk engine flagged are marked, and the mark comes from a rule having fired
 * on that record — never from a threshold applied here in the view.
 */

const ICON: Record<TimelineKind, LucideIcon> = {
  TRANSACTION: CreditCard,
  FAILED_PAYMENT: XCircle,
  DEVICE_FIRST_SEEN: Smartphone,
  DISPUTE: AlertTriangle,
  REFUND: RotateCcw,
  ALERT: AlertTriangle,
  ANOMALY: Activity,
};

const TONE: Record<TimelineKind, string> = {
  TRANSACTION: 'text-fg-3',
  FAILED_PAYMENT: 'text-risk-high',
  DEVICE_FIRST_SEEN: 'text-fg-3',
  DISPUTE: 'text-risk-critical',
  REFUND: 'text-fg-3',
  ALERT: 'text-risk-critical',
  ANOMALY: 'text-risk-elevated',
};

export function Timeline({ events }: { events: TimelineEvent[] }) {
  if (events.length === 0) {
    return (
      <div className="px-5 py-8 text-center">
        <p className="text-body text-fg">Nothing has happened to this subject yet.</p>
        <p className="mt-1 text-body-sm text-fg-3">
          The timeline fills as payments, disputes and alerts arrive.
        </p>
      </div>
    );
  }

  return (
    <ol className="relative px-5 py-2">
      <span
        className="absolute inset-y-2 left-[calc(1.25rem+7px)] w-px bg-line-subtle"
        aria-hidden
      />

      {events.map((event) => {
        const Icon = ICON[event.kind];
        return (
          <li key={event.id} className="relative flex gap-3 py-2.5">
            <span
              className={cn(
                'relative z-10 mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-surface',
                TONE[event.kind],
              )}
            >
              <Icon className="size-3.5" aria-hidden />
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="text-body text-fg">
                  {event.transactionId ? (
                    <Link
                      href={`/transactions/${event.transactionId}`}
                      className="hover:underline underline-offset-2"
                    >
                      {event.title}
                    </Link>
                  ) : (
                    event.title
                  )}
                </p>
                <div className="flex items-center gap-2">
                  {event.band ? <RiskBandBadge band={event.band} showIcon={false} /> : null}
                  {event.score !== null ? (
                    <span className="text-body-sm text-fg-2 tabular">{event.score}</span>
                  ) : null}
                  <time
                    dateTime={event.at}
                    title={formatIsoTitle(new Date(event.at))}
                    className="text-body-sm text-fg-3"
                  >
                    {formatTimestamp(new Date(event.at))}
                  </time>
                </div>
              </div>

              <p className="mt-0.5 text-body-sm text-fg-3">
                {event.detail}
                {event.flagged ? (
                  <span className="ml-2 text-micro uppercase text-risk-high">Flagged</span>
                ) : null}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function TimelineLegend({ events }: { events: TimelineEvent[] }) {
  const flagged = events.filter((event) => event.flagged).length;
  return (
    <span className="text-body-sm text-fg-3">
      {events.length} events · {flagged} flagged by the engine
    </span>
  );
}
