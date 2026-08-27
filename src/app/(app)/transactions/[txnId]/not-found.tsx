import Link from 'next/link';

export default function TransactionNotFound() {
  return (
    <div className="rounded-md border border-line bg-surface p-6">
      <h2 className="text-h3 text-fg">No such transaction</h2>
      <p className="mt-1 mb-4 max-w-[60ch] text-body text-fg-2">
        That identifier does not match any payment in this dataset.
      </p>
      <Link href="/transactions" className="text-body text-primary underline underline-offset-2">
        Back to transactions
      </Link>
    </div>
  );
}
