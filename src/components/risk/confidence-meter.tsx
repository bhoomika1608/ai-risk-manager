import { cn } from '@/lib/utils';

/**
 * Design.md §14: three segments plus the numeric value. Confidence is computed from
 * evidence completeness, never chosen, so it is shown as a measurement.
 */
const TIERS = [0.34, 0.67, 0.9];

export function ConfidenceMeter({
  confidence,
  className,
}: {
  confidence: number;
  className?: string;
}) {
  const filled = TIERS.filter((tier) => confidence >= tier).length;

  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <span className="flex gap-0.5" aria-hidden>
        {TIERS.map((tier, index) => (
          <span
            key={tier}
            className={cn('h-1 w-3 rounded-full', index < filled ? 'bg-slate' : 'bg-line')}
          />
        ))}
      </span>
      <span className="text-label text-fg-2 tabular">{confidence.toFixed(2)}</span>
      <span className="sr-only">confidence</span>
    </span>
  );
}
