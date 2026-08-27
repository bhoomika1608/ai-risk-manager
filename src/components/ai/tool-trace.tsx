import { Check, Loader2 } from 'lucide-react';
import type { ToolTraceEntry } from '@/types/ai';

/**
 * What the copilot actually looked at (PRD §6.5, Design.md §16).
 *
 * Streamed live while the turn runs. This is the part of the interaction that turns a
 * chat box into an analyst: the reader sees each lookup as it lands, so the answer
 * arrives with its method already visible rather than as an oracle's verdict.
 */
export function ToolTrace({ entries, running }: { entries: ToolTraceEntry[]; running: boolean }) {
  if (entries.length === 0 && !running) return null;

  return (
    <ol className="mt-2 space-y-1" aria-label="Lookups performed">
      {entries.map((entry, index) => (
        <li
          key={`${entry.name}-${index}`}
          className="flex items-baseline gap-1.5 text-micro text-fg-3"
        >
          <Check className="size-3 shrink-0 translate-y-0.5 text-success" aria-hidden />
          <span className="font-mono normal-case text-fg-2">{entry.name}</span>
          <span>{entry.summary}</span>
          {entry.rowCount > 0 ? <span className="tabular">({entry.rowCount})</span> : null}
        </li>
      ))}
      {running ? (
        <li className="flex items-center gap-1.5 text-micro text-fg-3">
          <Loader2 className="size-3 animate-spin" aria-hidden />
          Searching the evidence…
        </li>
      ) : null}
    </ol>
  );
}
