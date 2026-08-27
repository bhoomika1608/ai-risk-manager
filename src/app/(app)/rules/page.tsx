import { PageHeader } from '@/components/layout/page-header';
import { RuleTable } from '@/components/rules/rule-table';
import { listRules } from '@/server/queries/rules';
import { currentActor } from '@/server/auth/guard';
import { roleSatisfies } from '@/lib/roles';

export const metadata = { title: 'Risk rules · AI Risk Manager' };

/**
 * The rule set, in English (PRD §6.9).
 *
 * This page exists to answer "is the risk logic a black box" with a flat no. Every rule is
 * here with the description the engine ships with, the thresholds it reads, its firing
 * history, and how often a human overturned a case that rested on it.
 */
export default async function RulesPage() {
  const [rules, actor] = await Promise.all([listRules(), currentActor()]);
  const canEdit = actor !== null && roleSatisfies(actor.role, 'MANAGER');
  const disabled = rules.filter((rule) => !rule.enabled).length;

  return (
    <div>
      <PageHeader
        eyebrow="Configuration"
        title="Risk rules"
        description="Every rule that can raise a score, what it looks for, and what it has done. Tuning a rule changes what the product flags from now on; it never rewrites a score that has already been computed."
        actions={
          <span className="tabular text-body-sm text-fg-3">
            {rules.length} rules{disabled > 0 ? ` · ${disabled} disabled` : ''}
          </span>
        }
      />

      {canEdit ? null : (
        <p className="mb-4 rounded-md border border-line bg-surface px-4 py-2 text-body-sm text-fg-2">
          Rules are readable by everyone and editable by Risk Ops Managers.
        </p>
      )}

      <RuleTable rules={rules} canEdit={canEdit} />
    </div>
  );
}
