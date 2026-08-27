/**
 * Next's server startup hook. Importing the env module here means a missing or
 * malformed variable fails the boot with a named error, rather than surfacing as a
 * confusing runtime fault on the first request (Architecture.md §15).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('@/lib/env');
  }
}
