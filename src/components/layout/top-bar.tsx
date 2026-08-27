import { Badge } from '@/components/primitives';
import { WindowSelector } from './window-selector';
import { SignOutButton } from './sign-out-button';

/**
 * Design.md §11: 52px. The "Demo dataset" badge is permanent and mandated by
 * Rules.md §16.4 — no viewer should ever mistake this for live payment traffic.
 */
export function TopBar({
  breadcrumb,
  actor,
}: {
  breadcrumb: React.ReactNode;
  actor: { email: string };
}) {
  return (
    <header className="sticky top-0 z-20 flex h-13 items-center gap-4 border-b border-line bg-surface px-6">
      <div className="min-w-0 flex-1 text-body-sm text-fg-2">{breadcrumb}</div>
      <WindowSelector />
      <Badge variant="warning">Demo dataset</Badge>
      <span className="hidden text-body-sm text-fg-3 md:inline">{actor.email}</span>
      <SignOutButton />
    </header>
  );
}
