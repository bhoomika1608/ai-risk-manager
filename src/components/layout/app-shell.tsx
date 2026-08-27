import { Sidebar } from './sidebar';
import { TopBar } from './top-bar';
import type { Role } from '@/types';

/**
 * Design.md §4: fixed 232px sidebar, 52px top bar, content capped at 1600px with 24px
 * gutters. Below 1024px the sidebar drops out and the content takes the full width —
 * panels stack rather than data being hidden (Rules.md §14).
 */
export function AppShell({
  actor,
  breadcrumb,
  children,
}: {
  actor: { name: string; email: string; role: Role };
  breadcrumb: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-base">
      <Sidebar actor={actor} />
      <div className="lg:pl-58">
        <TopBar breadcrumb={breadcrumb} actor={actor} />
        <main className="mx-auto max-w-[1600px] px-6 py-6">{children}</main>
      </div>
    </div>
  );
}
