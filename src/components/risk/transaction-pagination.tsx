'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/primitives';
import type { Page } from '@/types';
import type { TransactionListItem } from '@/types/transactions';

export function TransactionPagination({
  page,
  current,
  onPageChange,
}: {
  page: Page<TransactionListItem>;
  current: number;
  onPageChange: (page: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(page.total / page.limit));
  const first = page.total === 0 ? 0 : page.offset + 1;
  const last = Math.min(page.offset + page.limit, page.total);

  return (
    <div className="flex items-center justify-between">
      <p className="text-body-sm text-fg-3" data-numeric>
        {first.toLocaleString('en-IN')}–{last.toLocaleString('en-IN')} of{' '}
        {page.total.toLocaleString('en-IN')}
      </p>

      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          disabled={current <= 1}
          onClick={() => onPageChange(current - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft className="size-4" />
          Previous
        </Button>
        <span className="text-body-sm text-fg-2 tabular">
          Page {current} of {totalPages.toLocaleString('en-IN')}
        </span>
        <Button
          variant="secondary"
          disabled={current >= totalPages}
          onClick={() => onPageChange(current + 1)}
          aria-label="Next page"
        >
          Next
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}
