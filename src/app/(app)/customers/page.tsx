import Link from 'next/link';
import { z } from 'zod';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/primitives';
import { PageHeader } from '@/components/layout/page-header';
import { RiskBandBadge } from '@/components/risk/risk-band-badge';
import { RiskScoreCell } from '@/components/risk/risk-score-gauge';
import { DEFAULT_PAGE_SIZE, listCustomers } from '@/server/queries/customers';
import { humaniseEnum } from '@/lib/format';

export const metadata = { title: 'Customers · AI Risk Manager' };

const searchSchema = z.object({
  q: z.string().max(64).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
});

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = searchSchema.parse(await searchParams);
  const page = await listCustomers({
    ...(params.q ? { query: params.q } : {}),
    offset: (params.page - 1) * DEFAULT_PAGE_SIZE,
    limit: DEFAULT_PAGE_SIZE,
  });

  return (
    <div>
      <PageHeader
        eyebrow="Investigation"
        title="Customers"
        description="Every account, with the risk score the engine computed from its behaviour."
      />

      {page.items.length === 0 ? (
        <div className="rounded-sm border border-line bg-surface px-6 py-10 text-center">
          <p className="text-body text-fg">No customers match that identifier.</p>
          <p className="mt-1 text-body-sm text-fg-3">Clear the search to see all accounts.</p>
        </div>
      ) : (
        <>
          <p className="mb-3 text-body-sm text-fg-3">
            {page.total.toLocaleString('en-IN')} customers
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Home</TableHead>
                <TableHead>Segment</TableHead>
                <TableHead numeric>Payments</TableHead>
                <TableHead>Band</TableHead>
                <TableHead numeric>Score</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.items.map((customer) => (
                <TableRow key={customer.id}>
                  <TableCell>
                    <Link
                      href={`/customers/${customer.id}`}
                      className="font-mono text-mono-sm text-fg hover:underline underline-offset-2"
                    >
                      {customer.id}
                    </Link>
                  </TableCell>
                  <TableCell className="text-fg-2">{customer.emailMasked}</TableCell>
                  <TableCell className="text-fg-2">
                    {customer.city}
                    <span className="ml-1 text-fg-3">{customer.country}</span>
                  </TableCell>
                  <TableCell className="text-fg-2">{humaniseEnum(customer.segment)}</TableCell>
                  <TableCell numeric>{customer.transactionCount}</TableCell>
                  <TableCell>
                    {customer.band ? (
                      <RiskBandBadge band={customer.band} showIcon={false} />
                    ) : (
                      <span className="text-fg-3">—</span>
                    )}
                  </TableCell>
                  <TableCell numeric>
                    <RiskScoreCell score={customer.score} band={customer.band} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </div>
  );
}
