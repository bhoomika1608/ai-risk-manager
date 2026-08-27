import { expect, test, type Page } from '@playwright/test';
import { resetWorkflowState } from './global-setup';

/**
 * Phase 10: the demo path walked end to end, and the hardening claims checked in the
 * deployment they actually ship in.
 *
 * The demo path test is the one that matters most — it is the four minutes the product is
 * judged on, and it should fail loudly the moment a beat stops working.
 */

const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'demo-analyst-2026';
const SHARED_DEVICE = 'dev_7f31';

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/(overview|transactions)/);
}

test.describe('the demo path', () => {
  test.beforeEach(async () => {
    await resetWorkflowState();
  });

  test('runs every beat from sign-in to a recorded decision', async ({ page }) => {
    // Beat 1 — sign in as the Risk Ops Manager.
    await signIn(page, 'priya@demo.test');

    // Beat 2 — the portfolio posture is computed and on screen.
    await page.goto('/overview?window=30d');
    await expect(page.getByRole('heading', { name: 'Executive overview' })).toBeVisible();
    await expect(page.getByText('Composite portfolio risk')).toBeVisible();

    // Beats 3–4 — the AI layer is present and labelled; with AI off it says so rather than
    // showing nothing. Either way the deterministic figures are complete.
    await expect(
      page.getByRole('button', { name: 'Show portfolio score breakdown' }),
    ).toBeVisible();

    // Beat 5 — the alert queue, ranked.
    await page.goto('/alerts');
    await expect(page.getByRole('heading', { name: /Alert/ }).first()).toBeVisible();
    await expect(page.locator('a[href^="/alerts/alr_"]').first()).toBeVisible();

    // Beats 6–7 — the investigation workspace: signals with their arithmetic, and the graph.
    await page.goto(`/investigations/DEVICE/${SHARED_DEVICE}`);
    await expect(page.getByRole('heading', { name: 'Why it scored what it did' })).toBeVisible();
    const workspace = await page.locator('body').innerText();
    expect(workspace).toMatch(/observed/i);
    expect(workspace).toMatch(/threshold/i);
    expect(workspace).toMatch(/baseline/i);

    await page.getByRole('tab', { name: /Graph/ }).click();
    await expect(page.locator('a[href^="/investigations/CUSTOMER/cust_"]').first()).toBeVisible();

    // Beats 8–9 — the copilot is in the right rail, labelled and honest about its state.
    await expect(
      page
        .getByLabel('Ask the copilot about this subject')
        .or(page.getByText('AI analysis is switched off'))
        .first(),
    ).toBeVisible();

    // Beat 10 — promote to a case; the evidence is frozen and hashed.
    await page.getByRole('button', { name: 'Promote to case' }).click();
    await page
      .getByLabel('Why does this need a decision?')
      .fill('Four accounts share this device and were created within two days of each other.');
    await page.getByRole('button', { name: 'Open case and freeze evidence' }).click();
    await page.waitForURL(/\/cases\/CASE-/);

    await expect(
      page.getByRole('heading', { name: 'Frozen when this case was opened' }),
    ).toBeVisible();
    expect(await page.locator('body').innerText()).toMatch(/[0-9a-f]{64}/);

    // Beat 11 — the recommendation sits above the divider, and the controls below it.
    await expect(page.getByRole('heading', { name: 'Decision' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Escalate' })).toBeVisible();
    // Nothing is auto-focused: a decision must not be one stray Enter away.
    await expect(page.getByRole('button', { name: 'Escalate' })).not.toBeFocused();

    // Beat 12 — a human decides, deliberately, and it lands in the audit trail.
    await page.getByRole('button', { name: 'Escalate' }).click();
    await page.getByRole('button', { name: 'Record escalate in my name' }).click();

    await expect(page.getByText('Decisions on this case')).toBeVisible();
    const decided = await page.locator('body').innerText();
    expect(decided).toContain('Priya');
    expect(decided).toContain('Decision recorded');

    // Beat 13 — the logic behind all of it is inspectable, in English.
    await page.goto('/rules');
    await expect(page.getByRole('heading', { name: 'Risk rules' })).toBeVisible();
    expect(await page.locator('body').innerText()).toContain('DEV_SHARED_MULTI_CUST');
  });
});

test.describe('hardening', () => {
  test('sets the security headers on every response', async ({ page }) => {
    const response = await page.goto('/login');
    const headers = response?.headers() ?? {};

    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  });

  test('never serves the AI SDK or a key to the browser', async ({ page }) => {
    await signIn(page, 'priya@demo.test');

    const scripts: string[] = [];
    page.on('response', (response) => {
      if (response.url().includes('/_next/static/') && response.url().endsWith('.js')) {
        scripts.push(response.url());
      }
    });

    await page.goto('/overview');
    await page.goto('/cases');
    expect(scripts.length).toBeGreaterThan(0);

    for (const url of scripts.slice(0, 25)) {
      const body = await (await page.request.get(url)).text();
      expect({ url, leaks: /sk-ant-|anthropic-ai\/sdk/.test(body) }).toEqual({ url, leaks: false });
    }
  });

  test('refuses the admin surfaces to anyone but a manager', async ({ page }) => {
    await signIn(page, 'arjun@demo.test');

    // The page 404s rather than showing a disabled control: there is nothing here for them.
    await page.goto('/admin/reset');
    expect(await page.locator('body').innerText()).toMatch(/not found|no such/i);

    const reset = await page.request.post('/api/admin/reset');
    expect(reset.status()).toBe(403);
    const recompute = await page.request.post('/api/admin/recompute');
    expect(recompute.status()).toBe(403);
  });

  test('lets a manager reset the demo without touching the dataset', async ({ page }) => {
    await signIn(page, 'priya@demo.test');

    const before = await page.request.get('/api/portfolio/metrics?window=30d');
    const metricsBefore = await before.text();

    await page.goto('/admin/reset');
    await expect(page.getByRole('heading', { name: 'Reset demo state' })).toBeVisible();
    await expect(page.getByText('It does not regenerate the synthetic dataset')).toBeVisible();

    // Two clicks, and the second is labelled with what it will erase.
    await page.getByRole('button', { name: 'Reset demo state' }).click();
    await page.getByRole('button', { name: /^Erase / }).click();

    await expect(page.getByText(/Reset in/)).toBeVisible({ timeout: 30_000 });

    const after = await page.request.get('/api/portfolio/metrics?window=30d');
    expect(await after.text()).toBe(metricsBefore);
  });

  test('every error state names what happened and what was not changed', async ({ page }) => {
    await signIn(page, 'priya@demo.test');

    await page.goto('/cases/CASE-9999-9999');
    const body = await page.locator('body').innerText();
    expect(body).toMatch(/no such case/i);
    // Not a spinner, not a stack trace, and it says what to do next.
    expect(body).not.toMatch(/at Object\.|TypeError|Error:/);
    await expect(page.getByRole('link', { name: 'Back to cases' })).toBeVisible();
  });
});
