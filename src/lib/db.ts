import 'server-only';
import { PrismaClient } from '@prisma/client';
import { env } from '@/lib/env';

/**
 * Prisma singleton. Next's dev server re-evaluates modules on every hot reload, which
 * would otherwise open a new pool per reload until Postgres refuses connections.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = db;
}
