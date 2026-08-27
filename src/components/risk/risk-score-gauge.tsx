import { cn } from '@/lib/utils';
import { RiskBandBadge } from './risk-band-badge';
import type { RiskBand } from '@/types';

/**
 * Design.md §14: a linear four-segment track, not a dial. Where a score sits *within*
 * its band is information a radial gauge throws away.
 *
 * Segment widths follow the published band ranges: 30 / 30 / 25 / 15.
 */

const SEGMENTS = [
  { band: 'LOW' as const, width: 30, className: 'bg-risk-low' },
  { band: 'ELEVATED' as const, width: 30, className: 'bg-risk-elevated' },
  { band: 'HIGH' as const, width: 25, className: 'bg-risk-high' },
  { band: 'CRITICAL' as const, width: 15, className: 'bg-risk-critical' },
];

export function RiskScoreGauge({
  score,
  band,
  className,
}: {
  score: number;
  band: RiskBand;
  className?: string;
}) {
  return (
    <div className={cn('space-y-3', className)}>
      <div className="flex items-baseline gap-3">
        <span className="text-display text-fg" data-numeric>
          {score}
        </span>
        <RiskBandBadge band={band} />
      </div>

      <div
        role="img"
        aria-label={`Risk score ${score} of 100, band ${band.toLowerCase()}`}
        className="relative"
      >
        <div className="flex h-1.5 w-full overflow-hidden rounded-full">
          {SEGMENTS.map((segment) => (
            <div
              key={segment.band}
              className={cn(
                segment.className,
                band === segment.band ? 'opacity-100' : 'opacity-30',
              )}
              style={{ width: `${segment.width}%` }}
            />
          ))}
        </div>
        <div
          className="absolute top-0 h-1.5 w-0.5 -translate-x-1/2 bg-fg"
          style={{ left: `${Math.min(100, Math.max(0, score))}%` }}
          aria-hidden
        />
      </div>

      <div className="flex justify-between text-micro uppercase text-fg-3" aria-hidden>
        <span>Low</span>
        <span>Elevated</span>
        <span>High</span>
        <span>Critical</span>
      </div>
    </div>
  );
}

/** Compact form for table cells: the numeral plus a band-coloured bar. */
export function RiskScoreCell({ score, band }: { score: number | null; band: RiskBand | null }) {
  if (score === null || band === null) {
    return <span className="text-fg-3">—</span>;
  }

  const bar = {
    LOW: 'bg-risk-low',
    ELEVATED: 'bg-risk-elevated',
    HIGH: 'bg-risk-high',
    CRITICAL: 'bg-risk-critical',
  }[band];

  return (
    <span className="inline-flex items-center justify-end gap-2">
      <span className={cn('h-4 w-0.75 rounded-full', bar)} aria-hidden />
      <span className="tabular">{score}</span>
    </span>
  );
}
