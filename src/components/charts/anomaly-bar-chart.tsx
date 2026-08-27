import { humaniseEnum } from '@/lib/format';
import type { AnomalyTypeCount } from '@/types/trends';

/**
 * Anomalies by type (Design.md §6, sanctioned chart 2).
 *
 * Horizontal bars, because the labels are long enough that a vertical axis would either
 * truncate them or rotate them. Each bar is split by classification so the length shows
 * volume and the fill shows how much of it is serious — a type with forty suspicious
 * findings and none critical is a different story from the reverse.
 */
export function AnomalyBarChart({ rows }: { rows: AnomalyTypeCount[] }) {
  if (rows.length === 0) {
    return <p className="text-body-sm text-fg-2">No anomalies were detected in this window.</p>;
  }

  const max = Math.max(...rows.map((row) => row.total));

  return (
    <div>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.type}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-body-sm text-fg-2">{humaniseEnum(row.type)}</span>
              <span className="tabular text-body-sm text-fg">{row.total}</span>
            </div>
            <div
              className="mt-1 flex h-3 overflow-hidden rounded-xs bg-sunken"
              role="img"
              aria-label={`${humaniseEnum(row.type)}: ${row.total} findings, ${row.critical} critical, ${row.highRisk} high risk, ${row.suspicious} suspicious`}
            >
              <Segment count={row.critical} max={max} className="bg-risk-critical" />
              <Segment count={row.highRisk} max={max} className="bg-risk-high" />
              <Segment count={row.suspicious} max={max} className="bg-risk-elevated" />
            </div>
          </li>
        ))}
      </ul>

      <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-micro uppercase text-fg-3">
        <Key className="bg-risk-critical" label="Critical" />
        <Key className="bg-risk-high" label="High risk" />
        <Key className="bg-risk-elevated" label="Suspicious" />
      </p>
      <p className="mt-1 text-micro text-fg-3">
        Counted from stored anomaly findings, each measured against its own 30-day baseline.
      </p>
    </div>
  );
}

function Segment({ count, max, className }: { count: number; max: number; className: string }) {
  if (count === 0) return null;
  return <span className={className} style={{ width: `${(count / max) * 100}%` }} />;
}

function Key({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`inline-block size-2 rounded-xs ${className}`} aria-hidden />
      {label}
    </span>
  );
}
