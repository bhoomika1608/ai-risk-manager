import { Skeleton } from '@/components/primitives';
export default function AlertLoading() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-7 w-3/5" />
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-32 w-full" />
      ))}
    </div>
  );
}
