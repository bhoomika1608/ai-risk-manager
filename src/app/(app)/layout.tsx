import { redirect } from 'next/navigation';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { AppShell } from '@/components/layout/app-shell';
import { currentActor } from '@/server/auth/guard';

/**
 * Session gate for the application. Middleware already redirects an unauthenticated
 * request, but this is the check that actually decides — middleware is defence in depth
 * (Architecture.md §10).
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await currentActor();
  if (!actor) redirect('/login');

  return (
    <NuqsAdapter>
      <AppShell actor={actor} breadcrumb={null}>
        {children}
      </AppShell>
    </NuqsAdapter>
  );
}
