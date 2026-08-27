import { readFileSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

/**
 * The AI suite behaves differently depending on whether the deployment has AI switched on,
 * and the dev server reads that from `.env`. Reading it here too means the tests branch on
 * the same value the server is actually running with, rather than on a guess.
 */
function envFlag(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    const line = readFileSync(new URL('./.env', import.meta.url), 'utf8')
      .split('\n')
      .find((entry) => entry.startsWith(`${name}=`));
    return line
      ?.slice(name.length + 1)
      .trim()
      .replace(/^["']|["']$/g, '');
  } catch {
    return undefined;
  }
}

process.env.AI_ENABLED = envFlag('AI_ENABLED') ?? 'false';
process.env.AI_PROVIDER = envFlag('AI_PROVIDER') ?? 'anthropic';

/**
 * End-to-end smoke coverage. Runs against an already-running dev server when one is up,
 * and starts its own otherwise, so the suite works both locally and in CI.
 *
 * Desktop viewport by default: this is a console for analysts on large screens
 * (Design.md §19).
 */
const PORT = Number(process.env.E2E_PORT ?? 3200);
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  // Cases opened by the suite are cleared first, so a rerun starts from the seeded state.
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `pnpm dev --port ${PORT}`,
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
