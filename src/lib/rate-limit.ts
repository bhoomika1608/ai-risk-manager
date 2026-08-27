import 'server-only';
import { RateLimitError } from '@/lib/errors';

/**
 * Sliding-window rate limiting (Architecture.md §13).
 *
 * In-memory, which is the honest scope for a single-process demo: it resets on restart
 * and does not coordinate across instances. A deployment behind more than one process
 * needs the Postgres-backed counter Architecture §17 describes — this module is the seam
 * for that, not a pretence that it is already solved.
 */

interface Window {
  hits: number[];
}

const WINDOW_MS = 60_000;
const buckets = new Map<string, Window>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Seconds until the oldest hit falls out of the window. */
  retryAfterSeconds: number;
}

export function checkRateLimit(
  key: string,
  limitPerMinute: number,
  now = Date.now(),
): RateLimitResult {
  const bucket = buckets.get(key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((at) => now - at < WINDOW_MS);

  if (bucket.hits.length >= limitPerMinute) {
    buckets.set(key, bucket);
    const oldest = bucket.hits[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1_000)),
    };
  }

  bucket.hits.push(now);
  buckets.set(key, bucket);
  return {
    allowed: true,
    remaining: Math.max(0, limitPerMinute - bucket.hits.length),
    retryAfterSeconds: 0,
  };
}

/** Throws `RateLimitError` rather than returning, for use at a route boundary. */
export function enforceRateLimit(
  key: string,
  limitPerMinute: number,
  now = Date.now(),
): RateLimitResult {
  const result = checkRateLimit(key, limitPerMinute, now);
  if (!result.allowed) {
    throw new RateLimitError(`Rate limit of ${limitPerMinute}/min exceeded for ${key}`);
  }
  return result;
}

/** Test seam. Never called from application code. */
export function resetRateLimits(): void {
  buckets.clear();
}
