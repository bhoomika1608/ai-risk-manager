'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/primitives';
import { AiFooter, AiPanel } from './ai-panel';
import { AiClaim } from './ai-claim';
import { InsufficientEvidence } from './insufficient-evidence';
import { AiDisabledState, AiErrorState } from './ai-error-state';
import type { AiBriefResponse } from '@/types/ai';

/**
 * The portfolio risk brief (PRD §6.2).
 *
 * Fetched from the client on purpose, against the grain of the rest of the app: the
 * deterministic overview must paint immediately and stay usable whatever the provider
 * does, so the brief loads into its own slot and its failure states are contained here
 * (NFR-7). Nothing on the page waits for it.
 */

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: AiBriefResponse }
  | { status: 'error'; code: string };

export function AiBrief({ window, enabled }: { window: string; enabled: boolean }) {
  const [state, setState] = useState<State>({ status: 'idle' });

  const load = useCallback(
    async (refresh: boolean) => {
      setState({ status: 'loading' });
      try {
        const response = await fetch('/api/ai/brief', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ window, refresh }),
        });
        const body = await response.json();

        if (!response.ok) {
          setState({ status: 'error', code: body?.error?.code ?? 'INTERNAL' });
          return;
        }
        setState({ status: 'ready', data: body.data });
      } catch {
        setState({ status: 'error', code: 'AI_UNAVAILABLE' });
      }
    },
    [window],
  );

  useEffect(() => {
    if (enabled) void load(false);
  }, [enabled, load]);

  if (!enabled) return <AiDisabledState />;

  if (state.status === 'loading' || state.status === 'idle') {
    return (
      <AiPanel>
        <div className="space-y-2 py-1" aria-busy="true">
          <div className="h-3 w-4/5 rounded-xs bg-raised" />
          <div className="h-3 w-3/5 rounded-xs bg-raised" />
          <div className="h-3 w-2/3 rounded-xs bg-raised" />
        </div>
        <p className="pt-1 text-micro uppercase text-fg-3">Reading the evidence…</p>
      </AiPanel>
    );
  }

  if (state.status === 'error') {
    return <AiErrorState code={state.code} onRetry={() => void load(true)} />;
  }

  const { output, model, generatedAt, cached, sourceCount, droppedClaims, truncated } = state.data;

  return (
    <AiPanel
      footer={
        <AiFooter
          confidence={output.confidence}
          model={model}
          generatedAt={generatedAt}
          sourceCount={sourceCount}
          cached={cached}
          droppedClaims={droppedClaims}
        />
      }
    >
      <p className="max-w-[72ch] text-body text-fg">{output.headline}</p>

      <ul className="mt-3 space-y-2">
        {output.drivers.map((driver) => (
          <li key={driver.claim} className="max-w-[72ch]">
            <AiClaim
              text={driver.claim}
              evidenceRefs={driver.evidenceRefs}
              metricLabel={driver.metricLabel}
              metricValue={driver.metricValue}
            />
          </li>
        ))}
      </ul>

      {output.whatChanged ? (
        <p className="mt-3 max-w-[72ch] text-body text-fg-2">
          <span className="text-micro uppercase text-fg-3">What changed </span>
          {output.whatChanged}
        </p>
      ) : null}

      {output.recommendedFocus.length > 0 ? (
        <div className="mt-3">
          <p className="text-micro uppercase text-fg-3">Where to look first</p>
          <ul className="mt-1 space-y-0.5">
            {output.recommendedFocus.map((focus) => (
              <li key={focus} className="text-body-sm text-fg-2">
                {focus}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <InsufficientEvidence items={output.insufficientEvidence} />

      {truncated ? (
        <p className="mt-2 text-micro uppercase text-fg-3">
          Evidence was truncated to fit the analysis budget
        </p>
      ) : null}

      <div className="mt-3">
        <Button variant="ghost" onClick={() => void load(true)}>
          <RefreshCw className="size-4" aria-hidden />
          Regenerate
        </Button>
      </div>
    </AiPanel>
  );
}
