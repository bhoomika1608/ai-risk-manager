'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import { Button } from '@/components/primitives';
import { AiFooter, AiPanel } from './ai-panel';
import { AiClaim } from './ai-claim';
import { AiDisabledState, AiErrorState } from './ai-error-state';
import { DECISION_LABELS } from '@/domain/case/workflow';
import type { AiRecommendationResponse } from '@/types/ai';

/**
 * The AI recommendation (PRD §6.7, Design.md §16).
 *
 * It renders inside the standard AI container and nowhere else, so a reader can always
 * tell generated text from computed fact at a glance. The recommended action is shown as
 * a *word*, never as a button: the controls live below the hard divider, and the model
 * gets no widget it could be mistaken for having pressed.
 *
 * `humanMustVerify` is rendered as an unticked checklist. It is the part of the output
 * that says what the machine could not see, and it belongs beside the advice rather than
 * folded into it.
 */

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: AiRecommendationResponse }
  | { status: 'error'; code: string };

export function AiRecommendation({
  caseId,
  enabled,
  canDecide,
  onGenerated,
}: {
  caseId: string;
  enabled: boolean;
  canDecide: boolean;
  onGenerated?: (generationId: string) => void;
}) {
  const [state, setState] = useState<State>({ status: 'idle' });

  const load = useCallback(
    async (refresh: boolean) => {
      setState({ status: 'loading' });
      try {
        const response = await fetch('/api/ai/recommend', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ caseId, refresh }),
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
    [caseId],
  );

  useEffect(() => {
    if (state.status === 'ready') onGenerated?.(state.data.generationId);
  }, [state, onGenerated]);

  if (!enabled) return <AiDisabledState />;

  if (state.status === 'idle') {
    return (
      <AiPanel eyebrow="AI recommendation">
        <p className="text-body-sm text-fg-2">
          {canDecide
            ? 'Draft a recommendation from the frozen evidence above. You decide; it advises.'
            : 'A recommendation can be drafted by an analyst. It is advice, not a decision.'}
        </p>
        {canDecide ? (
          <Button variant="secondary" className="mt-2" onClick={() => void load(false)}>
            <Sparkles className="size-4" aria-hidden />
            Draft a recommendation
          </Button>
        ) : null}
      </AiPanel>
    );
  }

  if (state.status === 'loading') {
    return (
      <AiPanel eyebrow="AI recommendation">
        <div className="space-y-2 py-1" aria-busy="true">
          <div className="h-3 w-4/5 rounded-xs bg-raised" />
          <div className="h-3 w-3/5 rounded-xs bg-raised" />
        </div>
        <p className="pt-1 text-micro uppercase text-fg-3">Reading the frozen evidence…</p>
      </AiPanel>
    );
  }

  if (state.status === 'error') {
    return <AiErrorState code={state.code} onRetry={() => void load(true)} />;
  }

  const { output, model, generatedAt, cached, sourceCount, droppedClaims } = state.data;

  return (
    <AiPanel
      eyebrow="AI recommendation"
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
      <p className="text-micro uppercase text-fg-3">Suggested: {DECISION_LABELS[output.action]}</p>
      <p className="mt-0.5 max-w-[72ch] text-body text-fg">{output.headline}</p>

      <div className="mt-2 max-w-[72ch]">
        <AiClaim text={output.rationale} evidenceRefs={output.evidenceRefs} />
      </div>

      <div className="mt-3">
        <p className="text-micro uppercase text-fg-3">A human should verify</p>
        <ul className="mt-1 space-y-0.5">
          {output.humanMustVerify.map((item) => (
            <li key={item} className="flex gap-1.5 text-body-sm text-fg-2">
              <span aria-hidden>☐</span>
              {item}
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-3 text-micro uppercase text-fg-3">
        Reversible: {output.reversible ? 'yes' : 'no'}
      </p>

      <div className="mt-3">
        <Button variant="ghost" onClick={() => void load(true)}>
          <RefreshCw className="size-4" aria-hidden />
          Regenerate
        </Button>
      </div>
    </AiPanel>
  );
}
