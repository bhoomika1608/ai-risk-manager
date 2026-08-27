'use client';

import { Button } from '@/components/primitives';

/**
 * Route-level boundary (Rules.md §10). States what happened and what to do next;
 * the underlying detail stays in the server log, never on screen.
 */
export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto flex max-w-lg flex-col items-start gap-4 px-6 py-24">
      <h1 className="text-h1 text-fg">Something failed on our side</h1>
      <p className="text-body text-fg-2">
        This screen could not be rendered. Nothing was changed. Retrying is safe.
      </p>
      <Button variant="secondary" onClick={reset}>
        Retry
      </Button>
    </main>
  );
}
