import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/primitives';
import { RiskBandBadge } from '@/components/risk/risk-band-badge';
import { DeltaIndicator } from '@/components/risk/delta-indicator';
import type { PortfolioOverview } from '@/types/portfolio';
export function CompositeScorePanel({
  composite,
  window,
}: {
  composite: PortfolioOverview['composite'];
  window: string;
}) {
  return (
    <section className="rounded-md border border-line bg-surface p-5">
      <p className="text-micro uppercase text-fg-3">Composite portfolio risk</p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="text-display font-bold tabular text-fg underline decoration-dotted underline-offset-4"
                aria-label="Show portfolio score breakdown"
              >
                {composite.score}
              </button>
            </TooltipTrigger>
            <TooltipContent>
              <ul className="space-y-1">
                {composite.components.map((component) => (
                  <li key={component.label}>
                    {component.label}: {(component.value * 100).toFixed(1)}%
                  </li>
                ))}
              </ul>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <RiskBandBadge band={composite.band} />
      </div>
      <div className="mt-3">
        <DeltaIndicator percentChange={composite.deltaPercent} comparedTo={`vs prior ${window}`} />
      </div>
    </section>
  );
}
