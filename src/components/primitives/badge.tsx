import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

/**
 * Design.md §8: 20px tall, 11px text, 3px radius, never more than two per table cell.
 * Risk variants carry a colour + a dot; the caller always supplies a text label too,
 * because severity is never communicated by colour alone (Rules.md §14).
 */
const badgeVariants = cva(
  cn(
    'inline-flex items-center gap-1.5 h-5 px-1.5 rounded-xs',
    'text-micro uppercase whitespace-nowrap border',
  ),
  {
    variants: {
      variant: {
        low: 'bg-risk-low-bg text-risk-low border-risk-low-border',
        elevated: 'bg-risk-elevated-bg text-risk-elevated border-risk-elevated-border',
        high: 'bg-risk-high-bg text-risk-high border-risk-high-border',
        critical: 'bg-risk-critical-bg text-risk-critical border-risk-critical-border',
        status: 'bg-transparent text-fg-2 border-line',
        rule: 'bg-sunken text-fg-2 border-line-subtle font-mono normal-case tracking-normal',
        count: 'bg-neutral-state text-fg-inverse border-transparent tabular',
        warning: 'bg-transparent text-warning border-warning',
      },
    },
    defaultVariants: { variant: 'status' },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {
  /** Renders the severity dot. Only meaningful on the four risk variants. */
  dot?: boolean;
}

export function Badge({ className, variant, dot = false, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props}>
      {dot ? <span aria-hidden className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

export { badgeVariants };
