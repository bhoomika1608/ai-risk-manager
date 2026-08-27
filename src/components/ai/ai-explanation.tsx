'use client';

import { useCallback, useState } from 'react';
import { Sparkle } from 'lucide-react';
import { Badge, Button } from '@/components/primitives';
import { AiFooter, AiPanel } from './ai-panel';
import { AiClaim } from './ai-claim';
import { InsufficientEvidence } from './insufficient-evidence';
import { AiDisabledState, AiErrorState } from './ai-error-state';
import type { AiExplanationResponse } from '@/types/ai';

/**
 * The plain-English reading of one payment's score (PRD §6.3).
 *
 * Loaded on request rather than automatically. The deterministic decomposition is already
 * on the page and is the authoritative answer; this adds an interpretation on top, and an
 * analyst should choose to ask for it rather than have every page view spend a generation.
 */

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: AiExplanationResponse }
  | { status: 'error'; code: string };

export function AiExplanation({
  transactionId,
  enabled,
}: {
  transactionId: string;
  enabled: boolean;
}) {
  const [state, setState] = useState<State>({ status: 'idle' });

  const load = useCallback(
    async (refresh: boolean) => {
      setState({ status: 'loading' });
      try {
        const response = await fetch('/api/ai/explain', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ transactionId, refresh }),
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
    [transactionId],
  );

  if (!enabled) return <AiDisabledState />;

  if (state.status === 'idle') {
    return (
      <AiPanel>
        <p className="max-w-[68ch] text-body-sm text-fg-2">
          The signals above are the authoritative answer. Ask for a reading of what they mean
          together, with every claim cited back to a record.
        </p>
        <Button variant="secondary" className="mt-3" onClick={() => void load(false)}>
          <Sparkle className="size-4" aria-hidden />
          Explain this score
        </Button>
      </AiPanel>
    );
  }

  if (state.status === 'loading') {
    return (
      <AiPanel>
        <div className="space-y-2 py-1" aria-busy="true">
          <div className="h-3 w-3/4 rounded-xs bg-raised" />
          <div className="h-3 w-2/3 rounded-xs bg-raised" />
        </div>
        <p className="pt-1 text-micro uppercase text-fg-3">Reading the evidence…</p>
      </AiPanel>
    );
  }

  if (state.status === 'error') {
    return <AiErrorState code={state.code} onRetry={() => void load(true)} />;
  }

  const { output, model, generatedAt, cached, sourceCount, droppedClaims } = state.data;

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
      <p className="max-w-[68ch] text-body text-fg">{output.summary}</p>

      <ul className="mt-3 space-y-2">
        {output.factors.map((factor) => (
          <li key={`${factor.ruleId}-${factor.label}`} className="max-w-[68ch]">
            <div className="flex flex-wrap items-baseline gap-2">
              <Badge variant="rule">{factor.ruleId}</Badge>
              <span className="text-body-sm text-fg-3">{factor.ruleName}</span>
            </div>
            <AiClaim text={factor.label} evidenceRefs={factor.evidenceRefs} />
          </li>
        ))}
      </ul>

      <div className="mt-3 border-t border-line-subtle pt-3">
        <p className="text-micro uppercase text-fg-3">A human should verify</p>
        <ul className="mt-1 space-y-1">
          {output.humanMustVerify.map((item) => (
            <li key={item} className="flex gap-2 text-body-sm text-fg-2">
              <span aria-hidden className="text-fg-3">
                ☐
              </span>
              {item}
            </li>
          ))}
        </ul>
      </div>

      <InsufficientEvidence items={output.insufficientEvidence} />
    </AiPanel>
  );
}
