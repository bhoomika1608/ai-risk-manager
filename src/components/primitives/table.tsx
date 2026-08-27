import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Design.md §7. Dense by default: 32px sticky header, 36px rows, subtle dividers,
 * no zebra striping (it competes with severity encoding), tabular numerals throughout.
 */

export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full overflow-x-auto rounded-sm border border-line">
      <table className={cn('w-full border-collapse text-body-sm', className)} {...props} />
    </div>
  );
}

export function TableHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn('bg-sunken', className)} {...props} />;
}

export function TableBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={className} {...props} />;
}

export function TableRow({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={cn(
        'border-b border-line-subtle last:border-b-0 transition-colors duration-100',
        'hover:bg-raised data-[selected=true]:bg-primary-50',
        className,
      )}
      {...props}
    />
  );
}

export interface TableHeadProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  numeric?: boolean;
}

export function TableHead({ className, numeric = false, ...props }: TableHeadProps) {
  return (
    <th
      scope="col"
      className={cn(
        'h-8 whitespace-nowrap px-3 text-micro uppercase text-fg-3 font-medium border-b border-line',
        numeric ? 'text-right' : 'text-left',
        className,
      )}
      {...props}
    />
  );
}

export interface TableCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  numeric?: boolean;
  mono?: boolean;
}

export function TableCell({ className, numeric = false, mono = false, ...props }: TableCellProps) {
  return (
    <td
      className={cn(
        // Rows stay one line tall: a wrapped cell breaks the vertical rhythm the density
        // depends on. Wide content scrolls the table instead (Design.md §7).
        'h-9 whitespace-nowrap px-3 text-fg align-middle',
        numeric && 'text-right tabular',
        mono && 'font-mono text-mono-sm text-fg-2',
        className,
      )}
      {...props}
    />
  );
}

export function TableCaption({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableCaptionElement>) {
  return (
    <caption className={cn('caption-bottom py-2 text-label text-fg-3', className)} {...props} />
  );
}
