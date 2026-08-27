import { expect, test, type Page } from '@playwright/test';

/**
 * The Phase 3 slice, walked end to end: sign in, browse scored transactions, open one
 * and read the decomposition behind its score.
 */

const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'demo-analyst-2026';

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/transactions**');
}

test.describe('authentication', () => {
  test('sends an unauthenticated visitor to sign-in and back to where they were going', async ({
    page,
  }) => {
    await page.goto('/transactions');
    await expect(page).toHaveURL(/\/login\?next=%2Ftransactions/);

    await signIn(page, 'priya@demo.test');
    await expect(page).toHaveURL(/\/transactions/);
    await expect(page.getByRole('heading', { name: 'Transactions' })).toBeVisible();
  });

  test('refuses the wrong password without revealing whether the account exists', async ({
    page,
  }) => {
    // Scoped to the form: Next renders its own role="alert" route announcer.
    const message = page.locator('form [role="alert"]');

    await page.goto('/login');
    await page.getByLabel('Email').fill('priya@demo.test');
    await page.getByLabel('Password').fill('not-the-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(message).toBeVisible();
    const known = await message.textContent();

    await page.getByLabel('Email').fill('nobody@demo.test');
    await page.getByLabel('Password').fill('not-the-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(message).toBeVisible();
    const unknown = await message.textContent();

    // A known account with a wrong password and an account that does not exist must be
    // indistinguishable, or the form becomes an account-enumeration oracle.
    expect(known).toBe(unknown);
    expect(known).not.toContain('password');
    await expect(page).toHaveURL(/\/login/);
  });

  test('signs out and locks the console again', async ({ page }) => {
    await signIn(page, 'priya@demo.test');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/login**');

    await page.goto('/transactions');
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe('transaction browsing', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
  });

  test('shows the shell with the demo-dataset marker', async ({ page }) => {
    await expect(page.getByText('Demo dataset')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Time window' })).toBeVisible();
  });

  test('lists real scored transactions', async ({ page }) => {
    const rows = page.locator('tbody tr');
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeGreaterThan(10);
    await expect(page.getByText(/transactions$/).first()).toBeVisible();
  });

  test('keeps filters and sort in the URL across a reload and the back button', async ({
    page,
  }) => {
    await page.goto('/transactions?sort=score&dir=desc&band=CRITICAL');
    await expect(page.locator('tbody tr').first()).toBeVisible();

    const firstId = await page
      .locator('tbody tr a[href^="/transactions/txn_"]')
      .first()
      .innerText();
    await page.reload();
    await expect(page.locator('tbody tr a[href^="/transactions/txn_"]').first()).toHaveText(
      firstId,
    );

    await page.goto('/transactions?sort=score&dir=desc');
    await page.goBack();
    await expect(page).toHaveURL(/band=CRITICAL/);
  });

  test('sorting by score puts the riskiest payments first', async ({ page }) => {
    await page.goto('/transactions?sort=score&dir=desc');
    const scores = await page.locator('tbody tr td:nth-child(8)').allInnerTexts();
    const numeric = scores
      .map((value) => Number(value.trim()))
      .filter((value) => !Number.isNaN(value));

    expect(numeric.length).toBeGreaterThan(5);
    expect([...numeric].sort((a, b) => b - a)).toEqual(numeric);
    expect(numeric[0]).toBeGreaterThan(60);
  });

  test('a transaction row is reachable and openable by keyboard alone', async ({ page }) => {
    await page.goto('/transactions?sort=score&dir=desc');
    const firstLink = page.locator('tbody tr a[href^="/transactions/txn_"]').first();
    await expect(firstLink).toBeVisible();

    await firstLink.focus();
    await expect(firstLink).toBeFocused();
    await page.keyboard.press('Enter');

    await page.waitForURL(/\/transactions\/txn_/);
    await expect(page.getByText('Why this payment scored what it did')).toBeVisible();
  });
});

test.describe('score decomposition', () => {
  test('every displayed score can be traced to the signals behind it', async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
    await page.goto('/transactions?sort=score&dir=desc');
    await page.locator('tbody tr a[href^="/transactions/txn_"]').first().click();
    await page.waitForURL(/\/transactions\/txn_/);

    // Targets the panel heading specifically: the AI disabled-state copy also contains
    // the phrase "computed by the rules engine".
    await expect(page.getByRole('heading', { name: 'Computed by the rules engine' })).toBeVisible();
    await expect(page.getByText('Why this payment scored what it did')).toBeVisible();

    // Each signal shows what was measured, what it was compared against, and its weight.
    const body = await page.locator('body').innerText();
    expect(body).toContain('Observed');
    expect(body).toContain('Threshold');
    expect(body).toContain('Baseline');
    expect(body).toContain('Weight');
    // Rendered uppercase by the design tokens, so matched case-insensitively.
    expect(body).toMatch(/evidence/i);
    expect(body).toContain('Raw score');

    // Evidence references resolve to the records they name.
    const evidence = page.locator('a[href^="/transactions/txn_"]').first();
    await expect(evidence).toBeVisible();
  });

  test('a viewer can read the console', async ({ page }) => {
    await signIn(page, 'neha@demo.test');
    await expect(page.getByRole('heading', { name: 'Transactions' })).toBeVisible();
    await expect(page.locator('tbody tr').first()).toBeVisible();
  });
});

test.describe('executive overview', () => {
  test('moves from overview into a real alert and its evidence hand-off', async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
    await page.goto('/overview?window=7d');

    await expect(page.getByRole('heading', { name: 'Executive overview' })).toBeVisible();
    await expect(page).toHaveURL(/window=7d/);
    await expect(page.getByText('Highest-priority open alerts')).toBeVisible();

    const alert = page.locator('a[href^="/alerts/alr_"]').first();
    await expect(alert).toBeVisible();
    await alert.click();
    await expect(page.getByText('Detected finding')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open investigation' })).toBeVisible();
  });
});
