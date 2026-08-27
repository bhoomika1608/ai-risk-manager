import Link from 'next/link';
import {
  Badge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/primitives';
import { RiskScoreCell } from '@/components/risk/risk-score-gauge';
import { formatPaise } from '@/lib/money';
import { formatIsoTitle, formatTimestamp, humaniseEnum, truncateId } from '@/lib/format';
import type { RelatedTransaction } from '@/types/investigation';

/**
 * Payments connected to the subject, each showing *why* (PRD §6.5).
 *
 * The explanation column is the point: a list of "related" rows without the relationship
 * named is an assertion, and this product does not make those.
 */
export function RelatedTransactions({ rows }: { rows: RelatedTransaction[] }) {
  if (rows.length === 0) {
    return (
      <div className="px-5 py-8 text-center">
        <p className="text-body text-fg">Nothing else shares an attribute with this payment.</p>
        <p className="mt-1 text-body-sm text-fg-3">
          No other payment matches it on device, location, amount or timing.
        </p>
      </div>
    );
  }

  return (
    <div className="px-5 pb-5">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Transaction</TableHead>
            <TableHead>Time</TableHead>
            <TableHead>Why it is related</TableHead>
            <TableHead>Status</TableHead>
            <TableHead numeric>Score</TableHead>
            <TableHead numeric>Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell>
                <Link
                  href={`/transactions/${row.id}`}
                  className="font-mono text-mono-sm text-fg hover:underline underline-offset-2"
                >
                  {truncateId(row.id)}
                </Link>
              </TableCell>
              <TableCell>
                <span title={formatIsoTitle(new Date(row.createdAt))}>
                  {formatTimestamp(new Date(row.createdAt))}
                </span>
              </TableCell>
              <TableCell className="max-w-[28rem] whitespace-normal">
                <span className="text-fg-2">{row.explanation}</span>
                <span className="mt-1 flex flex-wrap gap-1">
                  {row.reasons.map((reason) => (
                    <Badge key={reason} variant="status">
                      {humaniseEnum(reason)}
                    </Badge>
                  ))}
                </span>
              </TableCell>
              <TableCell>
                <Badge variant="status">{humaniseEnum(row.status)}</Badge>
              </TableCell>
              <TableCell numeric>
                <RiskScoreCell score={row.score} band={row.band} />
              </TableCell>
              <TableCell numeric>{formatPaise(BigInt(row.amountPaise))}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
