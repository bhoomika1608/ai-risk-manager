import 'server-only';
import { isAiEnabled } from '@/ai/client';

/**
 * Whether the explanation layer is switched on.
 *
 * A one-line seam so a page can ask without importing the AI tier itself: `src/app/**`
 * stays free of it, and the answer is a boolean rather than a client.
 */
export function aiEnabled(): boolean {
  return isAiEnabled();
}
