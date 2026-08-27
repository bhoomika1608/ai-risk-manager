import { cn } from '@/lib/utils';
import { formatIsoTitle, formatTimestamp } from '@/lib/format';
import { ConfidenceMeter } from '@/components/risk/confidence-meter';

/**
 * The container every AI surface sits in (Design.md §16).
 *
 * Distinguished by structure, not colour: a 2px left rule, a sunken ground and an
 * uppercase eyebrow. There is deliberately no "AI colour" — the moment generated text
 * gets its own hue it starts to look like a feature being sold rather than a section of
 * a report that can be checked.
 *
 * The footer is not decoration. Confidence, model, time and source count are what let a
 * reader judge how much weight to give what they just read.
 */
export function AiPanel({
  eyebrow = 'AI analysis',
  children,
  footer,
  className,
}: {
  eyebrow?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={eyebrow}
      className={cn(
        'rounded-md border border-line bg-sunken border-l-2 border-l-ai-rule',
        className,
      )}
    >
      <p className="px-4 pt-3 text-micro uppercase text-ai-label">{eyebrow}</p>
      <div className="px-4 py-2">{children}</div>
      {footer ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line-subtle px-4 py-2 text-micro uppercase text-fg-3">
          {footer}
        </div>
      ) : null}
    </section>
  );
}

export function AiFooter({
  confidence,
  model,
  generatedAt,
  sourceCount,
  cached,
  droppedClaims,
}: {
  confidence: number;
  model: string;
  generatedAt: string;
  sourceCount: number;
  cached: boolean;
  droppedClaims: number;
}) {
  return (
    <>
      <ConfidenceMeter confidence={confidence} />
      <span className="font-mono normal-case">{model}</span>
      <time dateTime={generatedAt} title={formatIsoTitle(new Date(generatedAt))}>
        {formatTimestamp(new Date(generatedAt))}
      </time>
      {sourceCount > 0 ? <span>{sourceCount} sources</span> : null}
      {cached ? <CachedBadge generatedAt={generatedAt} /> : null}
      {droppedClaims > 0 ? (
        <span className="text-warning">{droppedClaims} unverifiable claims withheld</span>
      ) : null}
    </>
  );
}

export function CachedBadge({ generatedAt }: { generatedAt: string }) {
  return (
    <span
      className="rounded-xs border border-line px-1.5 py-0.5"
      title={`Reused from the generation made at ${formatIsoTitle(new Date(generatedAt))}. The evidence has not changed since.`}
    >
      Cached
    </span>
  );
}
