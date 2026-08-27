import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { formatPaiseCompact } from '@/lib/money';
import { RiskBandBadge } from './risk-band-badge';
import type { PortfolioOverview } from '@/types/portfolio';
const band = { LOW: 'LOW', MEDIUM: 'ELEVATED', HIGH: 'HIGH', CRITICAL: 'CRITICAL' } as const;
export function EmergingPatternCard({
  pattern,
}: {
  pattern: PortfolioOverview['patterns'][number];
}) {
  return (
    <article className="border-l-2 border-risk-high p-4">
      <div className="flex items-start justify-between gap-3">
        <RiskBandBadge band={band[pattern.severity]} />
        <span className="text-body-sm tabular text-fg-2">
          {formatPaiseCompact(BigInt(pattern.exposurePaise))}
        </span>
      </div>
      <h3 className="mt-2 text-h3 text-fg">{pattern.title}</h3>
      <p className="mt-1 text-body-sm text-fg-2">
        {pattern.entityCount} related {pattern.entityCount === 1 ? 'entity' : 'entities'} in this
        alert cluster.
      </p>
      <Link
        className="mt-3 inline-flex items-center gap-1 text-body-sm text-primary hover:underline"
        href={`/alerts/${pattern.id}`}
      >
        Review alert <ArrowRight className="size-4" aria-hidden />
      </Link>
    </article>
  );
}
