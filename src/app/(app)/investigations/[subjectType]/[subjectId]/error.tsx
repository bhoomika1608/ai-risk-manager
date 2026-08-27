'use client';
import { Button } from '@/components/primitives';
export default function InvestigationError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="rounded-md border border-warning bg-surface p-6">
      <h2 className="text-h3">Investigation could not be loaded</h2>
      <p className="mt-2 mb-4 text-body text-fg-2">
        The underlying risk records were not changed. Retry to load the evidence.
      </p>
      <Button onClick={reset}>Retry</Button>
    </div>
  );
}
