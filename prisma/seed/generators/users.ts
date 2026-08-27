import { hash } from 'argon2';
import type { SeedUser } from '../types.ts';

/**
 * The three demo operators, one per role.
 *
 * Passwords are argon2id, the same as a real deployment would use — the demo differs
 * only in that the password is published rather than chosen by the user.
 */
const DEMO_USERS: ReadonlyArray<Omit<SeedUser, 'passwordHash'>> = [
  { id: 'usr_priya', email: 'priya@demo.test', name: 'Priya Sharma', role: 'MANAGER' },
  { id: 'usr_arjun', email: 'arjun@demo.test', name: 'Arjun Nair', role: 'ANALYST' },
  { id: 'usr_neha', email: 'neha@demo.test', name: 'Neha Kapoor', role: 'VIEWER' },
] as const;

export async function generateUsers(password: string): Promise<SeedUser[]> {
  const passwordHash = await hash(password, { type: 2 });
  return DEMO_USERS.map((user) => ({ ...user, passwordHash }));
}

export const DEMO_USER_EMAILS = DEMO_USERS.map((user) => user.email);
