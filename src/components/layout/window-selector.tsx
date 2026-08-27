'use client';

import { useQueryState } from 'nuqs';
import { cn } from '@/lib/utils';

import { DEFAULT_WINDOW, WINDOWS } from '@/lib/window';

/**
 * Design.md §11: the window selector is global and persistent, because "compared to
 * what?" is the question this product exists to answer.
 *
 * The value lives in the URL, so a view is shareable and the back button works
 * (Architecture.md §3).
 */

export function WindowSelector() {
  const [window, setWindow] = useQueryState('window', {
    defaultValue: DEFAULT_WINDOW,
    clearOnDefault: true,
    shallow: false,
  });

  return (
    <div
      role="group"
      aria-label="Time window"
      className="inline-flex items-center rounded-sm border border-line bg-inset p-0.5"
    >
      {WINDOWS.map((entry) => {
        const active = window === entry.value;
        return (
          <button
            key={entry.value}
            type="button"
            aria-pressed={active}
            onClick={() => void setWindow(entry.value)}
            className={cn(
              'h-6 rounded-xs px-2 text-label transition-colors duration-100',
              active ? 'bg-raised text-fg' : 'text-fg-2 hover:text-fg',
            )}
          >
            {entry.label}
          </button>
        );
      })}
    </div>
  );
}
