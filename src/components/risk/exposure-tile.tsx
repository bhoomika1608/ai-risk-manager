import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/primitives';
import { MetricTile } from './metric-tile';
export function ExposureTile({ value }: { value: string }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="block">
            <MetricTile label="Fraud exposure" value={value} href={'/transactions?band=HIGH'} />
          </span>
        </TooltipTrigger>
        <TooltipContent>
          Captured or authorised payments with score ≥70, multiplied by 35% for High or 70% for
          Critical.
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
