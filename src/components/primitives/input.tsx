import * as React from 'react';
import { cn } from '@/lib/utils';

/** Design.md §10: 32px, inset ground, 4px radius, error state on blur not per keystroke. */
export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export function Input({ className, invalid = false, ...props }: InputProps) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={cn(
        'h-8 w-full rounded-sm border bg-inset px-2.5 text-body text-fg',
        'placeholder:text-fg-3 disabled:text-fg-disabled',
        'transition-colors duration-100 hover:border-line-strong',
        invalid ? 'border-danger' : 'border-line',
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('block text-label text-fg-2 mb-1', className)} {...props} />;
}

export function FieldError({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p role="alert" className={cn('mt-1 text-label text-danger', className)} {...props} />;
}
