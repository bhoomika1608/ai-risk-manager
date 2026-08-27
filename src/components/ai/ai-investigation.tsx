'use client';

import { useCallback, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/primitives';
import { AiFooter, AiPanel } from './ai-panel';
import { StructuredFinding } from './structured-finding';
import { AiDisabledState, AiErrorState } from './ai-error-state';
import type { AiInvestigationResponse } from '@/types/ai';
import type { SubjectType } from '@/types/investigation';

/**
 * The investigation synthesis (PRD §6.6, Phases.md Phase 7 task 4).
 *
 * Generated on request rather than on page load. A synthesis is a considered read of a
 * whole subject, and running one for every page view would both cost more than it is
 * worth and imply the machine had already reached a conclusion before the analyst looked.
 */

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: AiInvestigationResponse }
  | { status: 'error'; code: string };

export function AiInvestigation({
  subjectType,
  subjectId,
  enabled,
  canUse,
}: {
  subjectType: SubjectType;
  subjectId: string;
  enabled: boolean;
  canUse: boolean;
}) {
  const [state, setState] = useState<State>({ status: 'idle' });

  const load = useCallback(
    async (refresh: boolean) => {
      setState({ status: 'loading' });
      try {
        const response = await fetch('/api/ai/investigate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ subjectType, subjectId, refresh }),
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
    [subjectId, subjectType],
  );

  if (!enabled) return <AiDisabledState />;

  if (state.status === 'idle') {
    return (
      <AiPanel eyebrow="AI synthesis">
        <p className="text-body-sm text-fg-2">
          {canUse
            ? "Summarise what this subject's evidence adds up to, with alternative readings."
            : 'A synthesis can be drafted by an analyst. Everything it would cite is already on this page.'}
        </p>
        {canUse ? (
          <Button variant="secondary" className="mt-2" onClick={() => void load(false)}>
            <Sparkles className="size-4" aria-hidden />
            Synthesise
          </Button>
        ) : null}
      </AiPanel>
    );
  }

  if (state.status === 'loading') {
    return (
      <AiPanel eyebrow="AI synthesis">
        <div className="space-y-2 py-1" aria-busy="true">
          <div className="h-3 w-4/5 rounded-xs bg-raised" />
          <div className="h-3 w-3/5 rounded-xs bg-raised" />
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
      eyebrow="AI synthesis"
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
      <StructuredFinding finding={output} />
    </AiPanel>
  );
}
