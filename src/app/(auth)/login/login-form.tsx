'use client';

import { useActionState } from 'react';
import { Button, FieldError, Input, Label } from '@/components/primitives';
import { signInAction, type SignInState } from '@/server/actions/auth';

const INITIAL: SignInState = { error: null };

export function LoginForm({ next }: { next: string | null }) {
  const [state, action, pending] = useActionState(signInAction, INITIAL);

  return (
    <form action={action} className="space-y-4">
      {next ? <input type="hidden" name="next" value={next} /> : null}

      <div>
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          autoFocus
          invalid={Boolean(state.error)}
        />
      </div>

      <div>
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          invalid={Boolean(state.error)}
        />
      </div>

      {state.error ? <FieldError>{state.error}</FieldError> : null}

      <Button type="submit" variant="primary" size="md" className="w-full" disabled={pending}>
        {pending ? 'Signing in…' : 'Sign in'}
      </Button>
    </form>
  );
}
