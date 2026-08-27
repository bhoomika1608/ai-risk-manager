import { cn } from '@/lib/utils';
import { deltaDirection, formatDelta } from '@/lib/format';

/**
 * Design.md §2.7: a delta never appears without the comparison it is against, and "up"
 * is the bad direction here because this measures risk, not revenue.
 */
const TONE = {
  WORSE: 'text-delta-worse',
  BETTER: 'text-delta-better',
  FLAT: 'text-delta-flat',
} as const;

export function DeltaIndicator({
  percentChange,
  comparedTo,
  className,
}: {
  percentChange: number;
  comparedTo: string;
  className?: string;
}) {
  const direction = deltaDirection(percentChange);

  return (
    <span className={cn('inline-flex items-baseline gap-1.5 text-body-sm', className)}>
      <span className={cn(TONE[direction], 'tabular')}>{formatDelta(percentChange)}</span>
      <span className="text-fg-3">{comparedTo}</span>
    </span>
  );
}
