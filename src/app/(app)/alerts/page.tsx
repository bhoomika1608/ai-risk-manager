import { z } from 'zod';
import { PageHeader } from '@/components/layout/page-header';
import { AlertBrowser } from '@/components/risk/alert-browser';
import { listAlerts } from '@/server/queries/alerts';
import { currentActor } from '@/server/auth/guard';
const schema = z.object({
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional().catch(undefined),
  status: z.enum(['OPEN', 'ACKNOWLEDGED', 'DISMISSED', 'ESCALATED']).optional().catch(undefined),
});
export const metadata = { title: 'Alerts · AI Risk Manager' };
export default async function AlertsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = schema.parse(await searchParams);
  const [page, actor] = await Promise.all([
    listAlerts({
      ...(params.severity ? { severity: params.severity } : {}),
      ...(params.status ? { status: params.status } : {}),
    }),
    currentActor(),
  ]);
  if (!actor) return null;
  return (
    <div>
      <PageHeader
        eyebrow="Operations"
        title="Alerts"
        description="Ranked by severity and exposure. Repeated fires are collapsed into one operational finding."
      />
      <AlertBrowser page={page} actor={actor} />
    </div>
  );
}
