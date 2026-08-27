import { AiClaim } from './ai-claim';
import { InsufficientEvidence } from './insufficient-evidence';
import { ToolTrace } from './tool-trace';
import type { AiCopilotResponse } from '@/types/ai';

/**
 * One answered turn (PRD §6.5).
 *
 * The three outcomes render as three different things on purpose. A refusal that looks
 * like a finding is the most dangerous output this product could produce, so
 * `INSUFFICIENT_EVIDENCE` and `OUT_OF_SCOPE` never reach the claim renderer at all.
 */
export function CopilotMessage({ turn }: { turn: AiCopilotResponse }) {
  const { output } = turn;

  if (output.outcome === 'OUT_OF_SCOPE') {
    return (
      <div className="rounded-sm border border-line bg-surface px-3 py-2">
        <p className="text-micro uppercase text-fg-3">Out of scope</p>
        <p className="mt-1 text-body-sm text-fg-2">{output.answer}</p>
      </div>
    );
  }

  if (output.outcome === 'INSUFFICIENT_EVIDENCE') {
    return (
      <div>
        <p className="max-w-[68ch] text-body text-fg-2">{output.answer}</p>
        <InsufficientEvidence items={output.missing} />
        <ToolTrace entries={output.toolTrace} running={false} />
      </div>
    );
  }

  return (
    <div>
      <p className="max-w-[68ch] text-body text-fg">{output.answer}</p>
      <ul className="mt-2 space-y-1.5">
        {output.claims.map((claim) => (
          <li key={claim.text} className="max-w-[68ch]">
            <AiClaim text={claim.text} evidenceRefs={claim.evidenceRefs} />
          </li>
        ))}
      </ul>
      {output.truncated ? (
        <p className="mt-2 text-micro uppercase text-fg-3">
          Evidence was truncated to fit the analysis budget
        </p>
      ) : null}
      {turn.droppedClaims > 0 ? (
        <p className="mt-1 text-micro uppercase text-warning">
          {turn.droppedClaims} unverifiable claims withheld
        </p>
      ) : null}
      <ToolTrace entries={output.toolTrace} running={false} />
    </div>
  );
}
