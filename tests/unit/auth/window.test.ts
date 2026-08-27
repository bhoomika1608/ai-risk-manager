import { describe, expect, it } from 'vitest';
import { DEFAULT_WINDOW, WINDOWS, windowToRange } from '@/lib/window';

const NOW = new Date('2026-08-22T12:00:00.000Z');
const DAY = 86_400_000;

describe('windowToRange', () => {
  it('resolves each window to a lower bound', () => {
    expect(windowToRange('24h', NOW).from?.getTime()).toBe(NOW.getTime() - DAY);
    expect(windowToRange('7d', NOW).from?.getTime()).toBe(NOW.getTime() - 7 * DAY);
    expect(windowToRange('30d', NOW).from?.getTime()).toBe(NOW.getTime() - 30 * DAY);
  });

  it('places no bound on "all"', () => {
    expect(windowToRange('all', NOW)).toEqual({});
  });

  it('ignores an unrecognised value rather than erroring', () => {
    // A mangled URL should still render a usable screen.
    expect(windowToRange('nonsense', NOW)).toEqual({});
  });

  it('offers the documented windows and defaults to 30 days', () => {
    expect(WINDOWS.map((entry) => entry.value)).toEqual(['24h', '7d', '30d', 'all']);
    expect(DEFAULT_WINDOW).toBe('30d');
  });
});
