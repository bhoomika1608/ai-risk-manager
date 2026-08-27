'use client';

import { Button } from '@/components/primitives';
import type { ErrorCode } from '@/types';

/**
 * Typed AI failure states (Architecture.md §8, Design.md §17).
 *
 * Each says what happened, what still works, and what to do. None of them substitutes
 * generated-looking text for a failure — there is no fallback that fabricates content.
 *
 * The wording matters most for AI_UNGROUNDED: withholding an analysis that could not be
 * verified is the product working, and it says so rather than apologising for it.
 */

type AiFailure = Extract<
  ErrorCode,
  'AI_UNAVAILABLE' | 'AI_MALFORMED' | 'AI_UNGROUNDED' | 'RATE_LIMITED' | 'NOT_FOUND'
>;

const COPY: Record<AiFailure, { title: string; detail: string; retryable: boolean }> = {
  AI_UNAVAILABLE: {
    title: 'AI analysis unavailable',
    detail: 'Risk scores and signals on this page are computed separately and are unaffected.',
    retryable: true,
  },
  AI_MALFORMED: {
    title: 'Analysis could not be read',
    detail: 'The response did not come back in the expected form, so nothing was shown.',
    retryable: true,
  },
  AI_UNGROUNDED: {
    title: 'Analysis withheld',
    detail:
      'This analysis could not be verified against the source records, so it was not shown. The deterministic figures on this page are unaffected.',
    retryable: true,
  },
  RATE_LIMITED: {
    title: 'Analysis limit reached',
    detail: 'Too many requests in the last minute. Try again shortly.',
    retryable: false,
  },
  NOT_FOUND: {
    title: 'Nothing to analyse',
    detail: 'There is no activity in this window for the AI to describe.',
    retryable: false,
  },
};

export function AiErrorState({ code, onRetry }: { code: string; onRetry?: () => void }) {
  const copy = COPY[code as AiFailure] ?? {
    title: 'Analysis unavailable',
    detail: 'Something failed on our side. The figures on this page are unaffected.',
    retryable: true,
  };

  return (
    <div className="rounded-md border border-warning bg-sunken px-4 py-3">
      <p className="text-micro uppercase text-ai-label">AI analysis</p>
      <p className="mt-1 text-body text-fg">{copy.title}</p>
      <p className="mt-0.5 max-w-[68ch] text-body-sm text-fg-2">{copy.detail}</p>
      {copy.retryable && onRetry ? (
        <Button variant="secondary" className="mt-3" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  );
}

/** Shown when the deployment has AI switched off entirely. */
export function AiDisabledState() {
  return (
    <div className="rounded-md border border-line bg-sunken px-4 py-3">
      <p className="text-micro uppercase text-ai-label">AI analysis</p>
      <p className="mt-1 text-body text-fg">AI analysis is switched off</p>
      <p className="mt-0.5 max-w-[68ch] text-body-sm text-fg-2">
        Every figure on this page is computed by the rules engine and is unaffected. Set AI_ENABLED
        to turn the explanation layer on.
      </p>
    </div>
  );
}
