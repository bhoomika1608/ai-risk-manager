import Link from 'next/link';
import { formatPaise } from '@/lib/money';
import { formatTimestamp } from '@/lib/format';
import { RiskBandBadge } from './risk-band-badge';
import type { PortfolioOverview } from '@/types/portfolio';
const band = { LOW: 'LOW', MEDIUM: 'ELEVATED', HIGH: 'HIGH', CRITICAL: 'CRITICAL' } as const;
export function IncidentStrip({ incidents }: { incidents: PortfolioOverview['incidents'] }) {
  if (incidents.length === 0)
    return (
      <p className="text-body text-fg-2">
        No open alerts in this window. Risk signals are below alerting thresholds.
      </p>
    );
  return (
    <ul className="divide-y divide-line-subtle">
      {incidents.map((incident) => (
        <li key={incident.id}>
          <Link
            href={`/alerts/${incident.id}`}
            className="flex items-center gap-3 py-3 hover:bg-raised"
          >
            <RiskBandBadge band={band[incident.severity]} />
            <span className="min-w-0 flex-1 truncate text-body text-fg">{incident.title}</span>
            <span className="tabular text-body-sm text-fg-2">
              {formatPaise(BigInt(incident.exposurePaise))}
            </span>
            <span className="hidden text-body-sm text-fg-3 md:block">
              {formatTimestamp(new Date(incident.createdAt))}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
