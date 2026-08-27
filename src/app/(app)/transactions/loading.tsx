import { Skeleton } from '@/components/primitives';

/** Design.md §17: skeletons match the final geometry so nothing shifts on load. */
export default function TransactionsLoading() {
  return (
    <div>
      <div className="mb-5 space-y-2">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-7 w-48" />
      </div>
      <Skeleton className="mb-3 h-8 w-full" />
      <div className="rounded-sm border border-line">
        <Skeleton className="h-8 w-full rounded-none" />
        {Array.from({ length: 12 }, (_, index) => (
          <div key={index} className="border-t border-line-subtle px-3 py-2.5">
            <Skeleton className="h-4 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
