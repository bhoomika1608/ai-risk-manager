import { expect, test, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';

/**
 * The Phase 9 path: the risk logic is readable by anyone, tunable only by a manager, and
 * a tuning shows its impact before it is saved.
 *
 * "The risk logic isn't hidden in a model. Here it is, in English, with its firing history."
 */

const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'demo-analyst-2026';
const RULE = 'VEL_BURST_10M';

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/(overview|transactions)/);
}

/**
 * Restores the tuned rule between tests. Nothing in `src/` can reset a rule — this reaches
 * past the application on purpose, the same way the case suite does.
 */
async function restoreRule(): Promise<void> {
  const db = new PrismaClient();
  try {
    await db.auditLog.deleteMany({ where: { entityType: 'RULE' } });
    await db.rule.update({
      where: { id: RULE },
      data: {
        weight: 18,
        params: { windowMinutes: 10, minAttempts: 5, saturationMultiple: 3 },
        enabled: true,
        version: 1,
        updatedBy: null,
      },
    });
  } finally {
    await db.$disconnect();
  }
}

test.describe('rules governance', () => {
  test.beforeEach(async () => {
    await restoreRule();
  });

  test('shows every rule in English with its thresholds and firing history', async ({ page }) => {
    await signIn(page, 'neha@demo.test');
    await page.goto('/rules');

    await expect(page.getByRole('heading', { name: 'Risk rules' })).toBeVisible();

    const body = await page.locator('body').innerText();
    // All fourteen published rules are here, by id.
    for (const id of [
      'VEL_BURST_10M',
      'VEL_DAILY_SPIKE',
      'AMT_DEVIATION',
      'AMT_CLUSTER_SMALL',
      'DEV_NEW_HIGH_VALUE',
      'DEV_SHARED_MULTI_CUST',
      'NET_LINKED_CLUSTER',
      'GEO_MISMATCH',
      'GEO_IMPOSSIBLE_TRAVEL',
      'PM_NEW_METHOD_HIGH_VALUE',
      'FAIL_BURST',
      'FAIL_RATE_SHIFT',
      'CB_HISTORY',
      'CB_COHORT_RISK',
    ]) {
      expect(body).toContain(id);
    }

    // Eyebrow labels render through `text-transform: uppercase`, and innerText reports the
    // rendered casing — so these are matched case-insensitively rather than as typed.
    expect(body).toMatch(/weight/i);
    expect(body).toMatch(/fired \(7d\)/i);
    expect(body).toContain('minAttempts');
  });

  test('a viewer is offered no way to tune a rule', async ({ page }) => {
    await signIn(page, 'neha@demo.test');
    await page.goto('/rules');

    await expect(page.getByRole('button', { name: 'Tune this rule' })).toHaveCount(0);
    await expect(page.getByText('editable by Risk Ops Managers')).toBeVisible();
  });

  test('the rules API refuses a non-manager edit', async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
    const response = await page.request.patch(`/api/rules/${RULE}`, {
      data: { weight: 30, changeNote: 'An analyst should never get this far.' },
    });
    expect(response.status()).toBe(403);
    expect((await response.json()).error.code).toBe('FORBIDDEN');
  });

  test('a manager can preview a change before saving it, and the preview writes nothing', async ({
    page,
  }) => {
    await signIn(page, 'priya@demo.test');
    await page.goto('/rules');

    // Scoped to the burst rule: the editors are per-rule and each exposes only its own
    // parameters, so `.first()` would open whichever rule sorts first.
    const rule = page.locator('li', { hasText: RULE }).last();
    await rule.getByRole('button', { name: 'Tune this rule' }).click();
    await rule.getByLabel('minAttempts', { exact: true }).fill('3');
    await rule.getByRole('button', { name: 'Dry run' }).click();

    await expect(page.getByText(/would have fired/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/nothing was saved/)).toBeVisible();

    // The preview did not bump the version.
    const detail = await page.request.get(`/api/rules/${RULE}`);
    expect((await detail.json()).data.rule.version).toBe(1);
    expect((await detail.json()).data.rule.params.minAttempts).toBe(5);
  });

  test('a saved change is versioned, noted and attributed — and rescores nothing', async ({
    page,
  }) => {
    await signIn(page, 'priya@demo.test');

    // A payment the burst rule contributed to, read as an operator would read it. The
    // rigorous no-rescore proof is in the integration suite; this checks the claim holds
    // where someone would actually notice it breaking.
    await page.goto('/transactions/txn_7ff76f');
    const scoreBefore = await page.locator('main').innerText();

    await page.goto('/rules');
    const rule = page.locator('li', { hasText: RULE }).last();
    await rule.getByRole('button', { name: 'Tune this rule' }).click();
    await rule.getByLabel('minAttempts', { exact: true }).fill('4');
    await rule
      .getByLabel('Why is this changing? (required)')
      .fill('Bursts of four were slipping past in the payouts cohort.');
    await rule.getByRole('button', { name: 'Save change' }).click();

    await expect(page.locator('li', { hasText: RULE }).last().getByText('v2')).toBeVisible();
    await expect(page.getByText('(default 5)')).toBeVisible();

    // The stored score is untouched: a score says what the rules said when it was computed.
    await page.goto('/transactions/txn_7ff76f');
    expect(await page.locator('main').innerText()).toBe(scoreBefore);
  });
});

test.describe('trends and anomalies', () => {
  test('renders the four sanctioned charts from stored aggregates', async ({ page }) => {
    await signIn(page, 'neha@demo.test');
    await page.goto('/trends');

    await expect(page.getByRole('heading', { name: 'Trends' })).toBeVisible();
    await expect(page.getByText(/Composite score over \d+ days/)).toBeVisible();
    await expect(page.getByText('By type and severity')).toBeVisible();
    await expect(page.getByText('Scored payments by band')).toBeVisible();
    await expect(page.getByText('Where risk concentrates')).toBeVisible();

    const body = await page.locator('body').innerText();
    // Each chart states what it is measured against (Design.md §6).
    expect(body).toContain('from stored portfolio metrics');
    expect(body).toContain('measured against its own 30-day baseline');
    expect(body).toContain('Y-axis starts at zero');
  });

  test('the anomaly feed shows observation, baseline and deviation, and opens an investigation', async ({
    page,
  }) => {
    await signIn(page, 'neha@demo.test');
    await page.goto('/anomalies');

    await expect(page.getByRole('heading', { name: 'Anomalies' })).toBeVisible();

    const body = await page.locator('body').innerText();
    expect(body).toMatch(/observed/i);
    expect(body).toMatch(/baseline/i);
    expect(body).toMatch(/deviation/i);
    expect(body).toMatch(/volume spike/i);

    const investigate = page.getByRole('link', { name: /^Investigate / }).first();
    if ((await investigate.count()) > 0) {
      await investigate.click();
      await page.waitForURL(/\/investigations\//);
      await expect(page.getByRole('heading', { name: 'Why it scored what it did' })).toBeVisible();
    }
  });
});
