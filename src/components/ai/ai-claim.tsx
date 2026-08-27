import { EvidenceChip } from '@/components/risk/evidence-chip';

/**
 * One AI claim with its evidence inline (Design.md §16).
 *
 * The chips sit in the prose rather than in a footnote list, because converting a claim
 * into the record that proves it is the single interaction this product's credibility
 * rests on — putting it two clicks away would defeat it.
 */
/** Chips shown inline before the rest are summarised. A row of forty is unreadable. */
const VISIBLE_CHIPS = 6;

export function AiClaim({
  text,
  evidenceRefs,
  metricLabel,
  metricValue,
}: {
  text: string;
  evidenceRefs: string[];
  metricLabel?: string;
  metricValue?: string;
}) {
  return (
    <p className="text-body text-fg-2">
      {text}
      {metricLabel && metricValue ? (
        <span className="ml-1.5 text-fg" title={metricLabel}>
          {metricLabel}: <span className="tabular">{metricValue}</span>
        </span>
      ) : null}
      {evidenceRefs.length > 0 ? (
        <span className="ml-1.5 inline-flex flex-wrap gap-1 align-middle">
          {evidenceRefs.slice(0, VISIBLE_CHIPS).map((reference) => (
            <EvidenceChip key={reference} reference={reference} />
          ))}
          {evidenceRefs.length > VISIBLE_CHIPS ? (
            // Said out loud rather than silently truncated: a reader who sees six chips
            // should know whether that was the whole citation or the start of it.
            <span
              className="text-micro text-fg-3"
              title={evidenceRefs.slice(VISIBLE_CHIPS).join(', ')}
            >
              +{evidenceRefs.length - VISIBLE_CHIPS} more
            </span>
          ) : null}
        </span>
      ) : null}
    </p>
  );
}
