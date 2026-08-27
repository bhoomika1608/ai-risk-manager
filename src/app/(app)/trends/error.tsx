'use client';

import { Button } from '@/components/primitives';

export default function TrendsError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="rounded-md border border-warning bg-surface p-6">
      <h2 className="text-h3 text-fg">Trends could not be loaded</h2>
      <p className="mt-1 mb-4 text-body text-fg-2">
        Nothing was changed. The stored daily metrics are unaffected.
      </p>
      <Button onClick={reset}>Retry</Button>
    </div>
  );
}
