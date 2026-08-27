'use client';

import { useTransition } from 'react';
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { X } from 'lucide-react';
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/primitives';
import { RISK_BANDS } from '@/types';
import {
  SORT_DIRECTIONS,
  TRANSACTION_SORT_FIELDS,
  TRANSACTION_STATUSES,
} from '@/types/transactions';
import { humaniseEnum } from '@/lib/format';
import { TransactionTable } from './transaction-table';
import { TransactionPagination } from './transaction-pagination';
import type { Page } from '@/types';
import type { TransactionListItem, TransactionSortField } from '@/types/transactions';

/**
 * Filter toolbar and table, bound to the URL.
 *
 * Every control writes to the query string rather than component state, so a filtered
 * view survives a refresh, works with the back button, and can be pasted to a colleague
 * (Architecture.md §3, Rules.md §4).
 */

const ANY = 'any';

const parsers = {
  band: parseAsStringLiteral([ANY, ...RISK_BANDS]).withDefault(ANY),
  status: parseAsStringLiteral([ANY, ...TRANSACTION_STATUSES]).withDefault(ANY),
  category: parseAsString.withDefault(''),
  q: parseAsString.withDefault(''),
  sort: parseAsStringLiteral(TRANSACTION_SORT_FIELDS).withDefault('createdAt'),
  dir: parseAsStringLiteral(SORT_DIRECTIONS).withDefault('desc'),
  page: parseAsInteger.withDefault(1),
};

export function TransactionBrowser({
  page,
  categories,
}: {
  page: Page<TransactionListItem>;
  categories: string[];
}) {
  const [pending, startTransition] = useTransition();
  const [state, setState] = useQueryStates(parsers, {
    shallow: false,
    startTransition,
    clearOnDefault: true,
  });

  const hasFilters =
    state.band !== ANY || state.status !== ANY || state.category !== '' || state.q !== '';

  const onSortChange = (field: TransactionSortField) => {
    void setState({
      sort: field,
      dir: state.sort === field && state.dir === 'desc' ? 'asc' : 'desc',
      page: 1,
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-64">
          <label htmlFor="txn-search" className="sr-only">
            Search by identifier
          </label>
          <Input
            id="txn-search"
            defaultValue={state.q}
            placeholder="Transaction, customer or device ID"
            onChange={(event) => void setState({ q: event.target.value || null, page: 1 })}
          />
        </div>

        <FilterSelect
          id="txn-band"
          label="Band"
          value={state.band}
          options={RISK_BANDS.map((band) => ({ value: band, label: humaniseEnum(band) }))}
          onChange={(value) => void setState({ band: value, page: 1 })}
        />

        <FilterSelect
          id="txn-status"
          label="Status"
          value={state.status}
          options={TRANSACTION_STATUSES.map((status) => ({
            value: status,
            label: humaniseEnum(status),
          }))}
          onChange={(value) => void setState({ status: value, page: 1 })}
        />

        <FilterSelect
          id="txn-category"
          label="Category"
          value={state.category === '' ? ANY : state.category}
          options={categories.map((category) => ({
            value: category,
            label: humaniseEnum(category),
          }))}
          onChange={(value) => void setState({ category: value === ANY ? null : value, page: 1 })}
        />

        {hasFilters ? (
          <Button
            variant="ghost"
            onClick={() =>
              void setState({ band: null, status: null, category: null, q: null, page: 1 })
            }
          >
            <X className="size-4" />
            Clear filters
          </Button>
        ) : null}

        <span className="ml-auto text-body-sm text-fg-3" aria-live="polite">
          {pending ? 'Loading…' : `${page.total.toLocaleString('en-IN')} transactions`}
        </span>
      </div>

      <div className={pending ? 'opacity-60 transition-opacity duration-100' : undefined}>
        <TransactionTable
          rows={page.items}
          sort={{ field: state.sort, direction: state.dir }}
          onSortChange={onSortChange}
        />
      </div>

      <TransactionPagination
        page={page}
        current={state.page}
        onPageChange={(next) => void setState({ page: next })}
      />
    </div>
  );
}

/**
 * Generic over the option type so a literal union survives the round trip: the URL
 * parsers accept only their own literals, and widening to `string` here would defeat them.
 */
function FilterSelect<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: T | typeof ANY;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T | typeof ANY) => void;
}) {
  return (
    <div className="w-40">
      <label htmlFor={id} className="mb-1 block text-label text-fg-2">
        {label}
      </label>
      <Select
        value={value}
        onValueChange={(next) => {
          if (next === ANY) return onChange(ANY);
          const match = options.find((option) => option.value === next);
          if (match) onChange(match.value);
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>Any</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
