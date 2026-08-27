/**
 * The global time window (Design.md §11).
 *
 * Pure and framework-free so both the server loaders and the client selector can use it.
 * Keeping it out of the selector module matters: a `'use client'` module's exports cannot
 * be called from a server component.
 */

export const WINDOWS = [
  { value: '24h', label: '24h', days: 1 },
  { value: '7d', label: '7d', days: 7 },
  { value: '30d', label: '30d', days: 30 },
  { value: 'all', label: 'All', days: null },
] as const;

export type WindowValue = (typeof WINDOWS)[number]['value'];

export const DEFAULT_WINDOW: WindowValue = '30d';

const MS_PER_DAY = 86_400_000;

/** Resolves a window into an absolute range. `all` places no lower bound. */
export function windowToRange(value: string, now: Date): { from?: Date } {
  const match = WINDOWS.find((entry) => entry.value === value);
  if (!match?.days) return {};
  return { from: new Date(now.getTime() - match.days * MS_PER_DAY) };
}
