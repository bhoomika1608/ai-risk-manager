'use client';

import { Button } from '@/components/primitives';

export default function TransactionDetailError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="rounded-md border border-warning bg-surface p-6">
      <h2 className="text-h3 text-fg">This transaction could not be loaded</h2>
      <p className="mt-1 mb-4 max-w-[60ch] text-body text-fg-2">
        Nothing was changed. The score and its signals are stored; this screen failed to read them.
      </p>
      <Button variant="secondary" onClick={reset}>
        Retry
      </Button>
    </div>
  );
}
