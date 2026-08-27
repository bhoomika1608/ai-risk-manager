/** Time-window helpers shared by the rules, detectors and baseline builders. */

export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;

export interface TimeWindow {
  start: Date;
  end: Date;
}

export function windowEndingAt(end: Date, durationMs: number): TimeWindow {
  return { start: new Date(end.getTime() - durationMs), end };
}

export function isWithin(value: Date, window: TimeWindow): boolean {
  const time = value.getTime();
  return time >= window.start.getTime() && time <= window.end.getTime();
}

/**
 * Events at or before `end` and no older than `durationMs`.
 * Rules use this so a transaction is only ever judged on information that existed when
 * it happened — never on what came afterwards.
 */
export function lookback<T>(
  items: readonly T[],
  end: Date,
  durationMs: number,
  timestampOf: (item: T) => Date,
): T[] {
  const window = windowEndingAt(end, durationMs);
  return items.filter((item) => isWithin(timestampOf(item), window));
}

/** Start of the UTC day containing `value`. */
export function startOfUtcDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

/** Start of the UTC hour containing `value`. */
export function startOfUtcHour(value: Date): Date {
  return new Date(Math.floor(value.getTime() / MS_PER_HOUR) * MS_PER_HOUR);
}

/** Groups items into consecutive buckets keyed by bucket-start epoch milliseconds. */
export function bucketBy<T>(
  items: readonly T[],
  timestampOf: (item: T) => Date,
  bucketStart: (value: Date) => Date,
): Map<number, T[]> {
  const buckets = new Map<number, T[]>();
  for (const item of items) {
    const key = bucketStart(timestampOf(item)).getTime();
    const bucket = buckets.get(key);
    if (bucket) bucket.push(item);
    else buckets.set(key, [item]);
  }
  return buckets;
}
