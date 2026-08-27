'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/primitives';

export function SignOutButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Sign out"
      title="Sign out"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await fetch('/api/session/sign-out', { method: 'POST' });
          router.replace('/login');
          // The shell is a server component; without this it would keep rendering the
          // signed-in view from cache until something else invalidated it.
          router.refresh();
        })
      }
    >
      <LogOut className="size-4" />
    </Button>
  );
}
