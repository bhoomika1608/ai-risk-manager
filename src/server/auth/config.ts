import 'server-only';
import NextAuth, { type DefaultSession } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { verify } from 'argon2';
import { z } from 'zod';
import { db } from '@/lib/db';
import { env } from '@/lib/env';
import { logger } from '@/lib/logger';
import { ROLES, type Role } from '@/types';

/**
 * Authentication (Architecture.md §10).
 *
 * Credentials with a JWT session, deliberately: the demo must not depend on a third
 * party being reachable, and role seeding has to be deterministic. The provider boundary
 * is thin enough that swapping to a hosted identity service is one module.
 *
 * The JWT carries `{ sub, role }`. A role change therefore takes effect at next sign-in,
 * which is an accepted MVP limitation.
 */

declare module 'next-auth' {
  interface Session {
    user: { id: string; role: Role } & DefaultSession['user'];
  }
  interface User {
    role: Role;
  }
}

const credentialsSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: env.AUTH_SECRET,
  session: { strategy: 'jwt', maxAge: 60 * 60 * 8 },
  pages: { signIn: '/login', error: '/login' },
  trustHost: true,
  providers: [
    Credentials({
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        const user = await db.user.findUnique({
          where: { email: parsed.data.email.toLowerCase() },
          select: { id: true, email: true, name: true, role: true, passwordHash: true },
        });

        // Verify against a dummy hash when the account is unknown, so a missing account
        // and a wrong password take the same time to answer.
        const valid = user
          ? await verify(user.passwordHash, parsed.data.password)
          : await verifyDummy(parsed.data.password);

        if (!user || !valid) {
          logger.warn('authentication failed', { email: parsed.data.email });
          return null;
        }

        logger.info('authentication succeeded', { userId: user.id, role: user.role });
        return { id: user.id, email: user.email, name: user.name, role: user.role };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) token.role = user.role;
      return token;
    },
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      // The token is external input, so its role is validated rather than trusted, and
      // an absent or unrecognised one falls back to the least privileged role.
      session.user.role = toRole(token.role) ?? 'VIEWER';
      return session;
    },
  },
});

function toRole(value: unknown): Role | null {
  for (const role of ROLES) {
    if (role === value) return role;
  }
  return null;
}

/**
 * A precomputed argon2id hash of a value no one will submit. Comparing against it keeps
 * the failure path's timing indistinguishable from a real account's.
 */
const DUMMY_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$c29tZS1jb25zdGFudC1zYWx0$0EJ1kFHUBcVJ7WEcbEBoCJ9SzVBqPTMUdBEDNBaJqjA';

async function verifyDummy(password: string): Promise<boolean> {
  try {
    return await verify(DUMMY_HASH, password);
  } catch {
    return false;
  }
}
