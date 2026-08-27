import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Design.md §17: skeletons match final geometry exactly so nothing shifts on load.
 * Deliberately shimmer-free — motion here would be decoration, not state.
 */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn('rounded-xs bg-raised', className)} {...props} />;
}
