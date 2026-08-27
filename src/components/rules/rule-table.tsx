import { Badge } from '@/components/primitives';
import { humaniseEnum } from '@/lib/format';
import { RuleEditor } from './rule-editor';
import type { RuleListItem } from '@/types/rules';
import type { RuleSeverity } from '@/domain/risk-engine/types';

/**
 * The rule set, in English (PRD §6.9).
 *
 * This page is the product's answer to "is the risk logic a black box". Every rule shows
 * the description the engine ships with, the thresholds it actually reads, how often it
 * fired, and how often a human overturned a case that rested on it. A rule nobody can
 * read is not governable.
 */

const SEVERITY_VARIANT: Record<RuleSeverity, 'low' | 'elevated' | 'high' | 'critical'> = {
  LOW: 'low',
  MEDIUM: 'elevated',
  HIGH: 'high',
  CRITICAL: 'critical',
};

export function RuleTable({ rules, canEdit }: { rules: RuleListItem[]; canEdit: boolean }) {
  return (
    <ul className="space-y-3">
      {rules.map((rule) => (
        <li key={rule.id} className="rounded-md border border-line bg-surface px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-mono-sm text-fg">{rule.id}</span>
            <Badge variant={SEVERITY_VARIANT[rule.severity]} dot>
              {humaniseEnum(rule.severity)}
            </Badge>
            <Badge variant="rule">{humaniseEnum(rule.category)}</Badge>
            {rule.enabled ? null : <Badge variant="warning">Disabled</Badge>}
            <span className="ml-auto text-micro uppercase text-fg-3">v{rule.version}</span>
          </div>

          <p className="mt-1 text-body text-fg">{rule.name}</p>
          <p className="mt-0.5 max-w-[80ch] text-body-sm text-fg-2">{rule.description}</p>

          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
            <Stat label="Weight">{rule.weight}</Stat>
            <Stat label="Fired (7d)">{rule.fires7d}</Stat>
            <Stat label="Cases seen">{rule.casesSeen}</Stat>
            <Stat label="Overturned">
              {rule.falsePositives}
              {rule.casesSeen > 0 ? (
                <span className="text-fg-3">
                  {' '}
                  ({Math.round((rule.falsePositives / rule.casesSeen) * 100)}%)
                </span>
              ) : null}
            </Stat>
          </dl>

          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {Object.entries(rule.params).map(([key, value]) => (
              <span key={key} className="text-body-sm text-fg-2">
                <span className="text-fg-3">{key}</span>{' '}
                <span className="tabular text-fg">{value}</span>
                {rule.defaultParams[key] !== value ? (
                  <span className="text-warning"> (default {rule.defaultParams[key]})</span>
                ) : null}
              </span>
            ))}
          </div>

          {canEdit ? (
            <div className="mt-3 border-t border-line-subtle pt-3">
              <RuleEditor rule={rule} />
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-micro uppercase text-fg-3">{label}</dt>
      <dd className="tabular text-body text-fg">{children}</dd>
    </div>
  );
}
