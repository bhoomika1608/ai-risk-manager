import Link from 'next/link';
import { Link2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { truncateId } from '@/lib/format';

/**
 * Design.md §16: the chip that turns a claim into a record. Every evidence reference
 * resolves to the entity it names in one click — this is the interaction the product's
 * credibility rests on.
 *
 * References whose destination does not exist as a page (a payment method, a dispute)
 * render as plain identifiers. Showing the reference unlinked is honest; hiding the
 * evidence, or linking somewhere that 404s, is not.
 */

const CHIP = cn(
  'inline-flex h-5 items-center gap-1 rounded-xs bg-evidence-bg px-1.5',
  'font-mono text-mono-sm text-evidence-fg',
);

export function EvidenceChip({ reference, className }: { reference: string; className?: string }) {
  const body = (
    <>
      <Link2 className="size-3" aria-hidden />
      {truncateId(reference)}
    </>
  );
  const linked = cn(CHIP, 'hover:underline underline-offset-2', className);

  if (reference.startsWith('txn_')) {
    return (
      <Link href={`/transactions/${reference}`} title={reference} className={linked}>
        {body}
      </Link>
    );
  }

  if (reference.startsWith('cust_')) {
    return (
      <Link href={`/customers/${reference}`} title={reference} className={linked}>
        {body}
      </Link>
    );
  }

  if (reference.startsWith('dev_')) {
    return (
      <Link href={`/investigations/DEVICE/${reference}`} title={reference} className={linked}>
        {body}
      </Link>
    );
  }

  if (reference.startsWith('alr_')) {
    return (
      <Link href={`/alerts/${reference}`} title={reference} className={linked}>
        {body}
      </Link>
    );
  }

  return (
    <span className={cn(CHIP, className)} title={reference}>
      {body}
    </span>
  );
}
