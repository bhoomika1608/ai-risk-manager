import { AlertTriangle, ShieldAlert, TrendingUp } from 'lucide-react';
import { Badge } from '@/components/primitives';
import { humaniseEnum } from '@/lib/format';
import type { RiskBand } from '@/types';

/**
 * Design.md §2.5: severity is never colour alone. Every band renders colour + label,
 * plus an icon wherever there is room for one.
 */

const VARIANT = {
  LOW: 'low',
  ELEVATED: 'elevated',
  HIGH: 'high',
  CRITICAL: 'critical',
} as const;

const ICON = {
  LOW: ShieldAlert,
  ELEVATED: TrendingUp,
  HIGH: AlertTriangle,
  CRITICAL: AlertTriangle,
} as const;

export function RiskBandBadge({ band, showIcon = true }: { band: RiskBand; showIcon?: boolean }) {
  const Icon = ICON[band];
  return (
    <Badge variant={VARIANT[band]} dot>
      {showIcon ? <Icon className="size-3" aria-hidden /> : null}
      {humaniseEnum(band)}
    </Badge>
  );
}
