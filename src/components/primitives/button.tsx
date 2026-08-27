import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

/**
 * Design.md §9. One primary per view region; danger is reserved for destructive
 * actions behind a confirmation. Decision controls are a separate component so they
 * can never inherit primary styling or autofocus.
 */
const buttonVariants = cva(
  cn(
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-sm',
    'text-body font-medium transition-colors duration-100',
    'disabled:pointer-events-none disabled:text-fg-disabled',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:size-4',
  ),
  {
    variants: {
      variant: {
        primary:
          'bg-primary text-primary-fg hover:bg-primary-hover active:bg-primary-active disabled:bg-raised',
        secondary:
          'bg-raised text-fg border border-line hover:border-line-strong disabled:bg-surface',
        ghost: 'text-fg-2 hover:bg-raised hover:text-fg',
        danger: 'bg-danger text-primary-fg hover:opacity-90 active:opacity-80',
      },
      size: {
        sm: 'h-8 px-3',
        md: 'h-9 px-4',
        icon: 'h-8 w-8 p-0',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'sm' },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Component = asChild ? Slot : 'button';
  return <Component className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { buttonVariants };
