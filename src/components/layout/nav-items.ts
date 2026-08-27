import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  AlertTriangle,
  FolderOpen,
  LayoutDashboard,
  Receipt,
  SlidersHorizontal,
  TrendingUp,
  UserRound,
} from 'lucide-react';

/**
 * Navigation structure (Design.md §11).
 *
 * Every entry now points at a built route. The `href: null` form remains supported so a
 * future surface can be shown in the architecture before it exists, without ever
 * navigating to a route that would 404.
 */

/** Routes that actually exist. Typed as a union so `next/link` accepts them directly. */
export type BuiltRoute =
  | '/overview'
  | '/alerts'
  | '/cases'
  | '/transactions'
  | '/customers'
  | '/anomalies'
  | '/rules'
  | '/trends';

export interface NavItem {
  label: string;
  href: BuiltRoute | null;
  icon: LucideIcon;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    label: 'Operations',
    items: [
      { label: 'Overview', href: '/overview', icon: LayoutDashboard },
      { label: 'Alerts', href: '/alerts', icon: AlertTriangle },
      { label: 'Cases', href: '/cases', icon: FolderOpen },
    ],
  },
  {
    label: 'Investigation',
    items: [
      { label: 'Transactions', href: '/transactions', icon: Receipt },
      { label: 'Customers', href: '/customers', icon: UserRound },
      { label: 'Anomalies', href: '/anomalies', icon: Activity },
    ],
  },
  {
    label: 'Configuration',
    items: [
      { label: 'Risk rules', href: '/rules', icon: SlidersHorizontal },
      { label: 'Trends', href: '/trends', icon: TrendingUp },
    ],
  },
] as const;
