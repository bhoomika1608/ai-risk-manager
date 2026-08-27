'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { NAV_GROUPS } from './nav-items';
import type { Role } from '@/types';

/** Design.md §11: 232px, surface ground, active item carries a 2px primary left rule. */
export function Sidebar({ actor }: { actor: { name: string; role: Role } }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-y-0 left-0 z-30 hidden w-58 flex-col border-r border-line bg-surface lg:flex"
    >
      <div className="flex h-13 items-center gap-2 border-b border-line px-4">
        <ShieldAlert className="size-4 text-primary" aria-hidden />
        <span className="text-label font-semibold tracking-wide text-fg">AI RISK MANAGER</span>
      </div>

      <div className="flex-1 overflow-y-auto py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="mb-5">
            <p className="px-4 pb-1.5 text-micro uppercase text-fg-3">{group.label}</p>
            <ul>
              {group.items.map((item) => {
                const active = item.href !== null && pathname.startsWith(item.href);
                const Icon = item.icon;

                if (item.href === null) {
                  return (
                    <li key={item.label}>
                      <span
                        aria-disabled="true"
                        title="Not built yet"
                        className="flex h-8 items-center gap-2.5 px-4 text-body text-fg-disabled"
                      >
                        <Icon className="size-4" aria-hidden />
                        {item.label}
                      </span>
                    </li>
                  );
                }

                return (
                  <li key={item.label}>
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'relative flex h-8 items-center gap-2.5 px-4 text-body transition-colors duration-100',
                        active
                          ? 'bg-raised text-fg before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary'
                          : 'text-fg-2 hover:bg-raised hover:text-fg',
                      )}
                    >
                      <Icon className="size-4" aria-hidden />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      <div className="border-t border-line px-4 py-3">
        <p className="truncate text-body-sm text-fg">{actor.name}</p>
        <p className="text-micro uppercase text-fg-3">{ROLE_LABEL[actor.role]}</p>
      </div>
    </nav>
  );
}

const ROLE_LABEL: Record<Role, string> = {
  MANAGER: 'Risk Ops Manager',
  ANALYST: 'Fraud Analyst',
  VIEWER: 'Viewer',
};
