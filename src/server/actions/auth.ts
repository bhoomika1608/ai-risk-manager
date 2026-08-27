'use server';

import { redirect } from 'next/navigation';
import { AuthError } from 'next-auth';
import { z } from 'zod';
import { signIn } from '@/server/auth/config';
import { logger } from '@/lib/logger';

/**
 * Authentication actions.
 *
 * The failure message is deliberately identical for an unknown account and a wrong
 * password: telling an attacker which of the two they got right is an enumeration
 * oracle, and the operator gains nothing from the distinction.
 */

const signInSchema = z.object({
  email: z.email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
  next: z.string().optional(),
});

export interface SignInState {
  error: string | null;
}

const GENERIC_FAILURE = 'Those credentials were not recognised.';

export async function signInAction(_state: SignInState, formData: FormData): Promise<SignInState> {
  const parsed = signInSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
    next: formData.get('next') ?? undefined,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? GENERIC_FAILURE };
  }

  // Only same-origin application paths. Rebuilt from a slice rather than passed through,
  // so a crafted `next` cannot send a signed-in operator anywhere but the console.
  const requested = parsed.data.next ?? '';
  const target: '/transactions' | `/transactions/${string}` = requested.startsWith('/transactions/')
    ? `/transactions/${requested.slice('/transactions/'.length)}`
    : '/transactions';

  try {
    await signIn('credentials', {
      email: parsed.data.email.toLowerCase(),
      password: parsed.data.password,
      redirect: false,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      logger.warn('sign-in rejected', { email: parsed.data.email, type: error.type });
      return { error: GENERIC_FAILURE };
    }
    throw error;
  }

  redirect(target);
}
