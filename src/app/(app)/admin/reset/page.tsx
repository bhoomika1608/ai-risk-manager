import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardContent, CardEyebrow, CardHeader, CardTitle } from '@/components/primitives';
import { ResetControl } from '@/components/admin/reset-control';
import { demoStateSummary } from '@/server/services/demo.service';
import { currentActor } from '@/server/auth/guard';
import { roleSatisfies } from '@/lib/roles';

export const metadata = { title: 'Reset demo · AI Risk Manager' };

/**
 * Demo reset (PRD §6.12).
 *
 * Not in the navigation on purpose: it is a rehearsal tool, not part of the product an
 * operator uses, and putting a destructive control in the sidebar invites a stray click.
 * A viewer or analyst who finds the URL gets a 404 rather than a disabled button — there
 * is nothing here for them to see.
 */
export default async function ResetPage() {
  const actor = await currentActor();
  if (actor === null || !roleSatisfies(actor.role, 'MANAGER')) notFound();

  const summary = await demoStateSummary();

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Reset demo state"
        description="Puts the workflow back to the seeded starting point: cases, decisions, notes, investigations, alert assignments, rule tuning and cached AI generations."
      />

      <Card>
        <CardHeader>
          <div>
            <CardEyebrow>What this clears</CardEyebrow>
            <CardTitle>Current workflow state</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <ResetControl summary={summary} />

          <div className="mt-6 border-t border-line-subtle pt-4">
            <h3 className="text-micro uppercase text-fg-3">What this does not do</h3>
            <p className="mt-1 max-w-[72ch] text-body-sm text-fg-2">
              It does not regenerate the synthetic dataset. The 25,000 seeded payments, their scores
              and their signals are deterministic and stay exactly as they are — which is what makes
              a rehearsal reproducible. To rebuild the world from scratch, run{' '}
              <code className="font-mono text-mono-sm text-fg">pnpm db:reset</code> at a terminal.
            </p>
            <p className="mt-2 max-w-[72ch] text-body-sm text-fg-2">
              The reset is itself written to the audit trail, so the record shows who cleared it and
              when.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
