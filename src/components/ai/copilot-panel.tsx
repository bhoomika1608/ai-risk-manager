'use client';

import { useCallback, useRef, useState } from 'react';
import { CornerDownLeft } from 'lucide-react';
import { Button } from '@/components/primitives';
import { AiFooter, AiPanel } from './ai-panel';
import { CopilotMessage } from './copilot-message';
import { SuggestedPrompts } from './suggested-prompts';
import { ToolTrace } from './tool-trace';
import { AiDisabledState, AiErrorState } from './ai-error-state';
import type { AiCopilotResponse, ToolTraceEntry } from '@/types/ai';
import type { SubjectType } from '@/types/investigation';

/**
 * The investigation copilot (PRD §6.5, Design.md §16).
 *
 * The stream carries events, not tokens: lookups appear as they happen, then one
 * validated answer arrives whole. Streaming prose would mean showing sentences before
 * grounding could check them, and a claim shown once has been believed even if it is
 * retracted a second later.
 *
 * Turns are kept in order so the reader can follow their own line of questioning; the
 * panel deliberately offers no action buttons, because answering a question is not a
 * decision and the copilot has no authority to make one.
 */

interface Turn {
  question: string;
  response: AiCopilotResponse | null;
  errorCode: string | null;
}

export function CopilotPanel({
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
  const [turns, setTurns] = useState<Turn[]>([]);
  const [live, setLive] = useState<ToolTraceEntry[]>([]);
  const [running, setRunning] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const ask = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (trimmed.length < 3 || running) return;

      setRunning(true);
      setLive([]);
      setDraft('');
      setTurns((previous) => [...previous, { question: trimmed, response: null, errorCode: null }]);

      const settle = (patch: Partial<Turn>) => {
        setTurns((previous) =>
          previous.map((turn, index) =>
            index === previous.length - 1 ? { ...turn, ...patch } : turn,
          ),
        );
      };

      try {
        const response = await fetch('/api/ai/copilot', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ subjectType, subjectId, question: trimmed }),
        });

        if (!response.ok || !response.body) {
          const body = await response.json().catch(() => null);
          settle({ errorCode: body?.error?.code ?? 'INTERNAL' });
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          // SSE frames are separated by a blank line; anything after the last one is a
          // partial frame and stays in the buffer.
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const line = frame.split('\n').find((part) => part.startsWith('data: '));
            if (!line) continue;
            const event = JSON.parse(line.slice(6));

            if (event.type === 'tool') {
              setLive((previous) => [...previous, event.entry as ToolTraceEntry]);
            } else if (event.type === 'answer') {
              settle({ response: event.result as AiCopilotResponse });
            } else if (event.type === 'error') {
              settle({ errorCode: event.error?.code ?? 'INTERNAL' });
            }
          }
        }
      } catch {
        settle({ errorCode: 'AI_UNAVAILABLE' });
      } finally {
        setRunning(false);
        setLive([]);
        inputRef.current?.focus();
      }
    },
    [running, subjectId, subjectType],
  );

  if (!enabled) return <AiDisabledState />;

  // A viewer would be refused at the route, so they are told plainly rather than offered a
  // control that fails on click (Design.md §17).
  if (!canUse) {
    return (
      <AiPanel eyebrow="Ask the copilot">
        <p className="text-body-sm text-fg-2">
          The copilot runs live lookups against the records, so it is available to analysts and
          managers. Everything it would cite is already on this page.
        </p>
      </AiPanel>
    );
  }

  const last = turns.at(-1);

  return (
    <AiPanel
      eyebrow="Ask the copilot"
      footer={
        last?.response ? (
          <AiFooter
            confidence={last.response.output.confidence}
            model={last.response.model}
            generatedAt={last.response.generatedAt}
            sourceCount={last.response.sourceCount}
            cached={last.response.cached}
            droppedClaims={last.response.droppedClaims}
          />
        ) : undefined
      }
    >
      <ol className="space-y-4">
        {turns.map((turn, index) => (
          <li key={`${index}-${turn.question}`}>
            <p className="text-body-sm text-fg-3">{turn.question}</p>
            <div className="mt-1.5">
              {turn.response ? (
                <CopilotMessage turn={turn.response} />
              ) : turn.errorCode ? (
                <AiErrorState code={turn.errorCode} />
              ) : (
                <ToolTrace entries={live} running={running} />
              )}
            </div>
          </li>
        ))}
      </ol>

      <form
        className="mt-3 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(draft);
        }}
      >
        <input
          ref={inputRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={running}
          maxLength={500}
          placeholder="Ask about this subject…"
          aria-label="Ask the copilot about this subject"
          className="min-w-0 flex-1 rounded-sm border border-line bg-surface px-2 py-1.5 text-body text-fg placeholder:text-fg-3 disabled:opacity-50"
        />
        <Button type="submit" variant="secondary" disabled={running || draft.trim().length < 3}>
          <CornerDownLeft className="size-4" aria-hidden />
          Ask
        </Button>
      </form>

      {turns.length === 0 ? (
        <div className="mt-2">
          <SuggestedPrompts onSelect={(prompt) => void ask(prompt)} disabled={running} />
        </div>
      ) : null}

      <p className="mt-2 text-micro text-fg-3">
        Answers cite the records they came from. The copilot cannot take action.
      </p>
    </AiPanel>
  );
}
