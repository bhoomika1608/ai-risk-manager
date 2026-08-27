import Link from 'next/link';

export default function CaseNotFound() {
  return (
    <div className="rounded-md border border-line bg-surface p-6">
      <h2 className="text-h3 text-fg">No such case</h2>
      <p className="mt-1 mb-4 max-w-[60ch] text-body text-fg-2">
        Case numbers look like CASE-2026-0001. That one does not exist in this dataset.
      </p>
      <Link href="/cases" className="text-body text-primary underline underline-offset-2">
        Back to cases
      </Link>
    </div>
  );
}
