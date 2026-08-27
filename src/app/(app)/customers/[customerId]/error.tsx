'use client';
import { Button } from '@/components/primitives';
export default function CustomerError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="rounded-md border border-warning bg-surface p-6">
      <h2 className="text-h3">Customer profile could not be loaded</h2>
      <Button className="mt-4" onClick={reset}>
        Retry
      </Button>
    </div>
  );
}
