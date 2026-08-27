'use client';

import { useState } from 'react';
import { AiRecommendation } from '@/components/ai';
import { DecisionPanel } from './decision-panel';
import type { DecisionRecord } from '@/types/cases';
import type { Role } from '@/types';

/**
 * Recommendation above, decision below, divider between (Design.md §16).
 *
 * They are one component because the decision must record *which* recommendation was on
 * screen when it was taken. Wiring that through the page would leave the link to chance,
 * and an audit trail that says "decided" without saying "against what advice" is missing
 * the interesting half.
 */
export function DecisionSection({
  caseId,
  decisions,
  canDecide,
  role,
  aiEnabled,
}: {
  caseId: string;
  decisions: DecisionRecord[];
  canDecide: boolean;
  role: Role;
  aiEnabled: boolean;
}) {
  const [recommendationId, setRecommendationId] = useState<string | undefined>(undefined);

  return (
    <div className="space-y-0">
      <AiRecommendation
        caseId={caseId}
        enabled={aiEnabled}
        canDecide={canDecide}
        onGenerated={setRecommendationId}
      />
      <div className="pt-4">
        <DecisionPanel
          caseId={caseId}
          decisions={decisions}
          canDecide={canDecide}
          role={role}
          {...(recommendationId ? { recommendationId } : {})}
        />
      </div>
    </div>
  );
}
