import Link from 'next/link';

export default function CustomerNotFound() {
  return (
    <div className="rounded-md border border-line bg-surface p-6">
      <h2 className="text-h3 text-fg">No such customer</h2>
      <p className="mt-1 mb-4 max-w-[60ch] text-body text-fg-2">
        That identifier does not match any account in this dataset.
      </p>
      <Link href="/customers" className="text-body text-primary underline underline-offset-2">
        Back to customers
      </Link>
    </div>
  );
}
