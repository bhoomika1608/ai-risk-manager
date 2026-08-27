import { Bot, FileText, Gavel, History } from 'lucide-react';
import { formatIsoTitle, formatTimestamp, humaniseEnum } from '@/lib/format';
import type { CaseEvent, CaseEventKind } from '@/types/cases';

/**
 * The case's full history (PRD §6.7, Rules.md §16.7).
 *
 * Everything is here in one list — notes, status changes, decisions, and every AI
 * generation with its model, prompt version and evidence hash. Nothing in this list can be
 * edited or removed; a correction appears as a later entry beside the thing it corrects.
 *
 * AI events carry their provenance inline rather than behind a disclosure, because "which
 * model, on what evidence" is precisely what a reviewer is checking.
 */

const ICONS: Record<CaseEventKind, typeof History> = {
  AUDIT: History,
  DECISION: Gavel,
  NOTE: FileText,
  AI_GENERATION: Bot,
};

export function AuditTrail({ events }: { events: CaseEvent[] }) {
  if (events.length === 0) {
    return <p className="text-body-sm text-fg-2">Nothing has happened to this case yet.</p>;
  }

  return (
    <ol className="space-y-3">
      {events.map((event) => {
        const Icon = ICONS[event.kind];
        return (
          <li key={event.id} className="flex gap-2">
            <Icon className="mt-0.5 size-4 shrink-0 text-fg-3" aria-hidden />
            <div className="min-w-0">
              <p className="text-body-sm text-fg">
                {humaniseEnum(event.action)}
                {event.actorName ? (
                  <span className="text-fg-2"> · {event.actorName}</span>
                ) : (
                  <span className="text-fg-3"> · automated</span>
                )}
              </p>
              {event.detail ? <p className="text-body-sm text-fg-2">{event.detail}</p> : null}
              {event.provenance ? (
                <p className="break-all text-micro text-fg-3">
                  <span className="font-mono normal-case">{event.provenance.model}</span> ·{' '}
                  <span className="font-mono normal-case">{event.provenance.promptVersion}</span> ·
                  evidence{' '}
                  <span className="font-mono normal-case">
                    {event.provenance.evidenceHash.slice(0, 16)}…
                  </span>
                </p>
              ) : null}
              <time
                dateTime={event.createdAt}
                title={formatIsoTitle(new Date(event.createdAt))}
                className="text-micro uppercase text-fg-3"
              >
                {formatTimestamp(new Date(event.createdAt))}
              </time>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
