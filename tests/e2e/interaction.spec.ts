import { expect, test, type Page } from '@playwright/test';

/**
 * Client interactivity: the filter toolbar, the window selector and the sort headers all
 * write to the URL rather than to component state, so a view survives a refresh and the
 * back button (Architecture.md §3).
 */

const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'demo-analyst-2026';

async function signIn(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill('arjun@demo.test');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/transactions**');
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('filtering by band writes to the URL and narrows the results', async ({ page }) => {
  const total = page.getByText(/transactions$/).first();
  const before = await total.innerText();

  await page.getByLabel('Band').click();
  await page.getByRole('option', { name: 'Critical' }).click();

  await expect(page).toHaveURL(/band=CRITICAL/);
  await expect(total).not.toHaveText(before);

  const bands = await page.locator('tbody tr td:nth-child(7)').allInnerTexts();
  expect(bands.length).toBeGreaterThan(0);
  expect(bands.every((value) => value.trim().toUpperCase() === 'CRITICAL')).toBe(true);
});

test('clearing filters restores the unfiltered view', async ({ page }) => {
  await page.goto('/transactions?band=CRITICAL&status=FAILED');
  await expect(page.getByRole('button', { name: /Clear filters/ })).toBeVisible();

  await page.getByRole('button', { name: /Clear filters/ }).click();
  await expect(page).not.toHaveURL(/band=/);
  await expect(page).not.toHaveURL(/status=/);
});

test('the sort header toggles direction through the URL', async ({ page }) => {
  await page.getByRole('button', { name: /Sort by Score/ }).click();
  // Descending is the default, so it is omitted from the URL rather than written to it.
  await expect(page).toHaveURL(/sort=score/);
  await expect(page).not.toHaveURL(/dir=/);

  await page.getByRole('button', { name: /Sort by Score/ }).click();
  await expect(page).toHaveURL(/dir=asc/);
});

test('the server applies the sort direction it is given', async ({ page }) => {
  // Loaded directly rather than by clicking, so the assertion cannot race a transition.
  await page.goto('/transactions?sort=score&dir=asc');
  await expect(page.locator('tbody tr').first()).toBeVisible();

  const ascending = (await page.locator('tbody tr td:nth-child(8)').allInnerTexts())
    .map((value) => Number(value.trim()))
    .filter((value) => !Number.isNaN(value));
  expect(ascending.length).toBeGreaterThan(10);
  expect([...ascending].sort((a, b) => a - b)).toEqual(ascending);

  await page.goto('/transactions?sort=score&dir=desc');
  await expect(page.locator('tbody tr').first()).toBeVisible();

  const descending = (await page.locator('tbody tr td:nth-child(8)').allInnerTexts())
    .map((value) => Number(value.trim()))
    .filter((value) => !Number.isNaN(value));
  expect([...descending].sort((a, b) => b - a)).toEqual(descending);
  expect(descending[0]).toBeGreaterThan(60);
});

test('the window selector changes the range in the URL', async ({ page }) => {
  await page
    .getByRole('group', { name: 'Time window' })
    .getByRole('button', { name: '24h' })
    .click();
  await expect(page).toHaveURL(/window=24h/);

  const rows = page.locator('tbody tr');
  await expect(rows.first()).toBeVisible();
});

test('pagination advances and shows a different page of rows', async ({ page }) => {
  await expect(page.getByText(/^1–50 of/)).toBeVisible();
  const firstIdOnPageOne = await page
    .locator('tbody tr a[href^="/transactions/txn_"]')
    .first()
    .innerText();

  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page).toHaveURL(/page=2/);
  // The range summary is server-rendered from the offset, so waiting on it waits for the
  // new page of rows rather than just the URL change.
  await expect(page.getByText(/^51–100 of/)).toBeVisible();

  const firstIdOnPageTwo = await page
    .locator('tbody tr a[href^="/transactions/txn_"]')
    .first()
    .innerText();
  expect(firstIdOnPageTwo).not.toBe(firstIdOnPageOne);
  await expect(page.getByText(/Page 2 of/)).toBeVisible();
});

test('searching by identifier narrows to that entity', async ({ page }) => {
  const customerCell = await page.locator('tbody tr td:nth-child(3)').first().innerText();
  const prefix = customerCell.trim().replace('…', '');

  await page.getByPlaceholder('Transaction, customer or device ID').fill(prefix);
  await expect(page).toHaveURL(new RegExp(`q=${prefix}`));
  await expect(page.locator('tbody tr').first()).toBeVisible();
});

test('an impossible filter shows the empty state rather than a blank table', async ({ page }) => {
  await page.goto('/transactions?q=txn_zzzzzz');
  await expect(page.getByText('No transactions match these filters.')).toBeVisible();
  await expect(page.getByText(/Widen the time window/)).toBeVisible();
});
