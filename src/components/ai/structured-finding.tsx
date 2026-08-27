import { AiClaim } from './ai-claim';
import { EvidenceChip } from '@/components/risk/evidence-chip';
import type { RenderedInvestigation } from '@/types/ai';

/**
 * A synthesised investigation finding (PRD §6.6).
 *
 * The alternative explanations are not an afterthought section — they are rendered with
 * the same weight as the narrative. An investigation tool that only ever argues one way
 * trains its operators to stop reading, and the person signing the decision is the one
 * who carries it.
 */
export function StructuredFinding({ finding }: { finding: RenderedInvestigation }) {
  return (
    <div>
      <p className="text-micro uppercase text-fg-3">{finding.patternName}</p>
      <p className="mt-0.5 max-w-[72ch] text-body text-fg">{finding.finding}</p>

      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1">
        <div>
          <dt className="text-micro uppercase text-fg-3">{finding.scope.transactionCountLabel}</dt>
          <dd className="tabular text-body text-fg">{finding.scope.transactionCountValue}</dd>
        </div>
        <div>
          <dt className="text-micro uppercase text-fg-3">{finding.scope.exposureLabel}</dt>
          <dd className="tabular text-body text-fg">{finding.scope.exposureValue}</dd>
        </div>
      </dl>

      {finding.scope.entityRefs.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {finding.scope.entityRefs.slice(0, 8).map((reference) => (
            <EvidenceChip key={reference} reference={reference} />
          ))}
        </div>
      ) : null}

      <ol className="mt-3 space-y-2">
        {finding.narrative.map((step, index) => (
          <li key={step.step} className="flex gap-2">
            <span className="tabular pt-0.5 text-micro text-fg-3">{index + 1}</span>
            <div className="max-w-[68ch]">
              <AiClaim text={step.step} evidenceRefs={step.evidenceRefs} />
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-3 rounded-sm border border-line bg-surface px-3 py-2">
        <p className="text-micro uppercase text-fg-3">Could also be</p>
        <ul className="mt-1 space-y-0.5">
          {finding.alternativeExplanations.map((alternative) => (
            <li key={alternative} className="text-body-sm text-fg-2">
              {alternative}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
