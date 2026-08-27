'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp } from 'lucide-react';
import {
  Badge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/primitives';
import { RiskScoreCell } from './risk-score-gauge';
import { RiskBandBadge } from './risk-band-badge';
import { formatPaise } from '@/lib/money';
import { formatIsoTitle, formatTimestamp, humaniseEnum, truncateId } from '@/lib/format';
import { cn } from '@/lib/utils';
import type {
  SortDirection,
  TransactionListItem,
  TransactionSortField,
} from '@/types/transactions';

/**
 * Design.md §7. Dense, tabular numerals, no zebra striping — stripes compete with the
 * severity encoding the row already carries.
 *
 * Sorting and pagination are server-side; the header only writes to the URL. The table
 * never holds a row the server did not send (Architecture.md §3).
 */

const columnHelper = createColumnHelper<TransactionListItem>();

export interface TransactionTableProps {
  rows: TransactionListItem[];
  sort: { field: TransactionSortField; direction: SortDirection };
  onSortChange: (field: TransactionSortField) => void;
}

export function TransactionTable({ rows, sort, onSortChange }: TransactionTableProps) {
  const router = useRouter();

  const columns = [
    columnHelper.accessor('id', {
      header: 'Transaction',
      // A real link, so the row is reachable by keyboard, announced as a link, and can be
      // opened in a new tab. The row-level click below is a mouse convenience on top of
      // it, not the only way in.
      cell: (info) => (
        <Link
          href={`/transactions/${info.getValue()}`}
          className="font-mono text-mono-sm text-fg hover:underline underline-offset-2"
          onClick={(event) => event.stopPropagation()}
        >
          {truncateId(info.getValue())}
        </Link>
      ),
    }),
    columnHelper.accessor('createdAt', {
      header: 'Time',
      cell: (info) => (
        <span title={formatIsoTitle(new Date(info.getValue()))}>
          {formatTimestamp(new Date(info.getValue()))}
        </span>
      ),
    }),
    columnHelper.accessor('customerId', {
      header: 'Customer',
      cell: (info) => (
        <span className="font-mono text-mono-sm text-fg-2">{truncateId(info.getValue(), 10)}</span>
      ),
    }),
    columnHelper.accessor('merchantCategory', {
      header: 'Category',
      cell: (info) => <span className="text-fg-2">{humaniseEnum(info.getValue())}</span>,
    }),
    columnHelper.accessor('geoCity', {
      header: 'Location',
      cell: (info) => (
        <span className="text-fg-2">
          {info.getValue()}
          <span className="ml-1 text-fg-3">{info.row.original.geoCountry}</span>
        </span>
      ),
    }),
    columnHelper.accessor('status', {
      header: 'Status',
      cell: (info) => <Badge variant="status">{humaniseEnum(info.getValue())}</Badge>,
    }),
    columnHelper.accessor('band', {
      header: 'Band',
      cell: (info) => {
        const band = info.getValue();
        return band ? (
          <RiskBandBadge band={band} showIcon={false} />
        ) : (
          <span className="text-fg-3">—</span>
        );
      },
    }),
    columnHelper.accessor('score', {
      header: 'Score',
      cell: (info) => <RiskScoreCell score={info.getValue()} band={info.row.original.band} />,
    }),
    columnHelper.accessor('amountPaise', {
      header: 'Amount',
      cell: (info) => formatPaise(BigInt(info.getValue())),
    }),
  ];

  const table = useReactTable({ data: rows, columns, getCoreRowModel: getCoreRowModel() });

  const SORTABLE: Partial<Record<string, TransactionSortField>> = {
    createdAt: 'createdAt',
    score: 'score',
    amountPaise: 'amount',
  };
  const NUMERIC = new Set(['score', 'amountPaise']);

  if (rows.length === 0) {
    return (
      <div className="rounded-sm border border-line bg-surface px-6 py-10 text-center">
        <p className="text-body text-fg">No transactions match these filters.</p>
        <p className="mt-1 text-body-sm text-fg-3">
          Widen the time window or clear a filter to see more.
        </p>
      </div>
    );
  }

  return (
    <Table>
      <TableHeader>
        {table.getHeaderGroups().map((headerGroup) => (
          <TableRow key={headerGroup.id}>
            {headerGroup.headers.map((header) => {
              const sortField = SORTABLE[header.column.id];
              const numeric = NUMERIC.has(header.column.id);
              const active = sortField && sort.field === sortField;

              return (
                <TableHead key={header.id} numeric={numeric}>
                  {sortField ? (
                    <button
                      type="button"
                      onClick={() => onSortChange(sortField)}
                      aria-label={`Sort by ${String(header.column.columnDef.header)}`}
                      className={cn(
                        'inline-flex items-center gap-1 uppercase transition-colors duration-100 hover:text-fg',
                        active && 'text-fg',
                      )}
                    >
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      {active ? (
                        sort.direction === 'desc' ? (
                          <ArrowDown className="size-3" aria-hidden />
                        ) : (
                          <ArrowUp className="size-3" aria-hidden />
                        )
                      ) : null}
                    </button>
                  ) : (
                    flexRender(header.column.columnDef.header, header.getContext())
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        ))}
      </TableHeader>

      <TableBody>
        {table.getRowModel().rows.map((row) => (
          <TableRow
            key={row.id}
            className="cursor-pointer focus-within:bg-raised"
            onClick={() => router.push(`/transactions/${row.original.id}`)}
          >
            {row.getVisibleCells().map((cell) => (
              <TableCell key={cell.id} numeric={NUMERIC.has(cell.column.id)}>
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
