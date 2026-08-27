import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

/**
 * `DATABASE_URL` is read from `.env` here rather than left to arrive by accident.
 * Instantiating a PrismaClient loads `.env` as a side effect, which used to be the only
 * reason the suite had an environment at all — and made it depend on import order.
 */
function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const line = readFileSync(new URL('./.env', import.meta.url), 'utf8')
      .split('\n')
      .find((entry) => entry.startsWith('DATABASE_URL='));
    return line
      ? line
          .slice('DATABASE_URL='.length)
          .trim()
          .replace(/^["']|["']$/g, '')
      : '';
  } catch {
    return '';
  }
}

/**
 * Integration suite. Requires a running Postgres and a seeded database:
 *   docker compose up -d db && pnpm db:reset
 *
 * Kept separate from the unit config so `pnpm test` stays infrastructure-free.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'server-only': fileURLToPath(new URL('./tests/stubs/server-only.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    // The non-database variables are declared here rather than inherited by accident.
    // They were previously only present because instantiating PrismaClient loads `.env` as
    // a side effect, which made the suite depend on import order: a file that imported the
    // logger before a PrismaClient failed at module load.
    env: {
      DATABASE_URL: databaseUrl(),
      AUTH_SECRET: 'test-secret-value-with-at-least-32-chars',
      AUTH_URL: 'http://localhost:3000',
      AI_ENABLED: 'false',
      AI_MODEL_SYNTHESIS: 'claude-opus-5',
      AI_MODEL_COPILOT: 'claude-sonnet-5',
      RULE_SET_VERSION: 'v1',
      LOG_LEVEL: 'debug',
    },
    testTimeout: 30_000,
    // Shared database: parallel files would contend over the same rows.
    fileParallelism: false,
  },
});
