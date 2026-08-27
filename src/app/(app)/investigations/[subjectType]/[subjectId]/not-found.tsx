import Link from 'next/link';

export default function InvestigationNotFound() {
  return (
    <div className="rounded-md border border-line bg-surface p-6">
      <h2 className="text-h3 text-fg">No such subject</h2>
      <p className="mt-1 mb-4 max-w-[60ch] text-body text-fg-2">
        An investigation can be opened on a transaction, a customer or a device. That identifier
        does not match any of them in this dataset.
      </p>
      <Link href="/alerts" className="text-body text-primary underline underline-offset-2">
        Back to alerts
      </Link>
    </div>
  );
}
