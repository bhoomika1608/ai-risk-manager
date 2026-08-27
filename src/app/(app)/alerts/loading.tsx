import { Skeleton } from '@/components/primitives';
export default function AlertsLoading() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-8 w-40" />
      {Array.from({ length: 8 }, (_, index) => (
        <Skeleton key={index} className="h-18 w-full" />
      ))}
    </div>
  );
}
