import { humaniseEnum } from '@/lib/format';
import type { BandCount } from '@/types/trends';
import type { RiskBand } from '@/types';

/**
 * Scored payments by risk band (Design.md §6, sanctioned chart 3).
 *
 * The one chart where band colour is correct rather than decorative: the series *is* the
 * band. Every band is drawn even at zero, so the shape is comparable between runs — a
 * histogram that silently drops an empty bucket makes a portfolio look healthier than it is.
 */

const BAR: Record<RiskBand, string> = {
  LOW: 'bg-risk-low',
  ELEVATED: 'bg-risk-elevated',
  HIGH: 'bg-risk-high',
  CRITICAL: 'bg-risk-critical',
};

export function DistributionChart({ rows }: { rows: BandCount[] }) {
  const total = rows.reduce((sum, row) => sum + row.customers, 0);
  if (total === 0) {
    return <p className="text-body-sm text-fg-2">Nothing has been scored yet.</p>;
  }

  const max = Math.max(...rows.map((row) => row.customers));

  return (
    <div>
      <div className="flex h-40 items-end gap-3">
        {rows.map((row) => (
          <div key={row.band} className="flex flex-1 flex-col items-center justify-end gap-1">
            <span className="tabular text-body-sm text-fg">{row.customers}</span>
            <div
              className={`w-full rounded-xs ${BAR[row.band]}`}
              style={{ height: `${max === 0 ? 0 : Math.max(2, (row.customers / max) * 100)}%` }}
              role="img"
              aria-label={`${humaniseEnum(row.band)}: ${row.customers} payments`}
            />
            <span className="text-micro uppercase text-fg-3">{humaniseEnum(row.band)}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-micro text-fg-3">
        {total} scored payments, banded by the published curve. Y-axis starts at zero.
      </p>
    </div>
  );
}
