import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // `server-only` throws by design outside a React Server Component graph.
      // Unit tests exercise the same modules in plain Node, so it is stubbed out.
      'server-only': fileURLToPath(new URL('./tests/stubs/server-only.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    // Modules under test read env at load. These are test fixtures, not secrets, so the
    // suite never depends on a developer's local .env being present or correct.
    env: {
      DATABASE_URL: 'postgresql://risk:risk@localhost:5432/ai_risk_manager_test',
      AUTH_SECRET: 'test-secret-value-with-at-least-32-chars',
      AUTH_URL: 'http://localhost:3000',
      AI_ENABLED: 'false',
      AI_MODEL_SYNTHESIS: 'claude-opus-5',
      AI_MODEL_COPILOT: 'claude-sonnet-5',
      RULE_SET_VERSION: 'v1',
      LOG_LEVEL: 'error',
    },
  },
});
