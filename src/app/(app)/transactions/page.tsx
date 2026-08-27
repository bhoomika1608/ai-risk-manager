import { z } from 'zod';
import { PageHeader } from '@/components/layout/page-header';
import { TransactionBrowser } from '@/components/risk/transaction-filters';
import {
  DEFAULT_PAGE_SIZE,
  listMerchantCategories,
  listTransactions,
} from '@/server/queries/transactions';
import { RISK_BANDS } from '@/types';
import {
  SORT_DIRECTIONS,
  TRANSACTION_SORT_FIELDS,
  TRANSACTION_STATUSES,
} from '@/types/transactions';
import { DEFAULT_WINDOW, windowToRange } from '@/lib/window';

export const metadata = { title: 'Transactions · AI Risk Manager' };

/**
 * Search params are user input and are validated before they reach a query. Anything
 * unrecognised falls back to the default rather than erroring — a mangled URL should
 * still show a usable screen (Rules.md §5).
 */
const searchSchema = z.object({
  band: z.enum(RISK_BANDS).optional().catch(undefined),
  status: z.enum(TRANSACTION_STATUSES).optional().catch(undefined),
  category: z.string().max(64).optional().catch(undefined),
  q: z.string().max(64).optional().catch(undefined),
  sort: z.enum(TRANSACTION_SORT_FIELDS).default('createdAt').catch('createdAt'),
  dir: z.enum(SORT_DIRECTIONS).default('desc').catch('desc'),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
  window: z.string().max(8).default(DEFAULT_WINDOW).catch(DEFAULT_WINDOW),
});

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const params = searchSchema.parse(raw);
  const range = windowToRange(params.window, new Date());

  const [page, categories] = await Promise.all([
    listTransactions({
      filters: {
        ...(params.band ? { band: params.band } : {}),
        ...(params.status ? { status: params.status } : {}),
        ...(params.category ? { merchantCategory: params.category } : {}),
        ...(params.q ? { query: params.q } : {}),
        ...(range.from ? { from: range.from } : {}),
      },
      sort: { field: params.sort, direction: params.dir },
      offset: (params.page - 1) * DEFAULT_PAGE_SIZE,
      limit: DEFAULT_PAGE_SIZE,
    }),
    listMerchantCategories(),
  ]);

  return (
    <div>
      <PageHeader
        eyebrow="Investigation"
        title="Transactions"
        description="Every payment, scored by the rules engine. Open one to see the signals behind its score."
      />
      <TransactionBrowser page={page} categories={categories} />
    </div>
  );
}
