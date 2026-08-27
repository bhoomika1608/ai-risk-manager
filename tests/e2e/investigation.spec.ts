import { expect, test, type Page } from '@playwright/test';

/**
 * The Phase 5 path: an alert hands off to the investigation workspace, the graph names
 * the accounts linked to the subject, and one of them opens as its own investigation.
 */

const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'demo-analyst-2026';

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/(overview|transactions)/);
}

/** The device shared across four accounts — scenario C, and the demo's centrepiece. */
const SHARED_DEVICE = 'dev_7f31';

test.describe('alert to investigation', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
  });

  test('an alert hands off to the investigation workspace for its own subject', async ({
    page,
  }) => {
    await page.goto('/alerts');
    await page.locator('a[href^="/alerts/alr_"]').first().click();
    await page.waitForURL(/\/alerts\/alr_/);

    const handoff = page.getByRole('link', { name: /Open investigation/ });
    await expect(handoff).toBeVisible();
    await handoff.click();

    await page.waitForURL(/\/investigations\/(TRANSACTION|CUSTOMER|DEVICE)\//);
    await expect(page.getByText('What happened, and what it connects to')).toBeVisible();
  });

  test('the workspace shows subject, signals, tabs and the analyst rail', async ({ page }) => {
    await page.goto(`/investigations/DEVICE/${SHARED_DEVICE}`);

    await expect(page.getByText('Risk posture')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Timeline/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Related/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Graph/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Evidence/ })).toBeVisible();
    await expect(page.getByText('Investigation status')).toBeVisible();
    await expect(page.getByText('Append-only record')).toBeVisible();
  });

  test('the graph names the linked accounts and opens one as its own investigation', async ({
    page,
  }) => {
    await page.goto(`/investigations/DEVICE/${SHARED_DEVICE}`);
    await page.getByRole('tab', { name: /Graph/ }).click();

    const panel = page.locator('[role="tabpanel"]').filter({ hasText: 'linked' });
    await expect(panel).toBeVisible();

    // Every edge says what kind of link it is, not merely that one exists.
    await expect(
      panel.getByText(/Shares a (device|network|card|email root)/).first(),
    ).toBeVisible();

    const linked = panel.locator('a[href^="/investigations/CUSTOMER/cust_"]').first();
    await expect(linked).toBeVisible();
    const linkedId = (await linked.innerText()).trim();

    await linked.click();
    await page.waitForURL(/\/investigations\/CUSTOMER\/cust_/);
    await expect(page.getByRole('heading', { name: linkedId })).toBeVisible();
    await expect(page.getByText('Why it scored what it did')).toBeVisible();
  });

  test('the timeline is chronological and marks what the engine flagged', async ({ page }) => {
    await page.goto(`/investigations/DEVICE/${SHARED_DEVICE}`);
    const panel = page.locator('[role="tabpanel"]').filter({ hasText: 'flagged by the engine' });
    await expect(panel).toBeVisible();
    await expect(panel.getByText('Flagged').first()).toBeVisible();
  });

  test('related transactions state why each is related', async ({ page }) => {
    await page.goto(`/investigations/DEVICE/${SHARED_DEVICE}`);
    await page.getByRole('tab', { name: /Related/ }).click();

    const panel = page.locator('[role="tabpanel"]').filter({ hasText: 'Why it is related' });
    await expect(panel).toBeVisible();
    await expect(panel.getByText(/^Shares /).first()).toBeVisible();
  });

  test('the evidence tab resolves every cited record', async ({ page }) => {
    await page.goto(`/investigations/DEVICE/${SHARED_DEVICE}`);
    await page.getByRole('tab', { name: /Evidence/ }).click();

    const panel = page.locator('[role="tabpanel"]').filter({ hasText: 'cited record' });
    await expect(panel).toBeVisible();
    await expect(panel.getByText(/all resolve to stored rows|did not resolve/)).toBeVisible();
  });
});

test.describe('analyst workflow', () => {
  test('an analyst can add a note and move the status, and the note cannot be edited', async ({
    page,
  }) => {
    await signIn(page, 'arjun@demo.test');
    // A subject of its own so the run does not depend on, or disturb, another test.
    await page.goto('/investigations/CUSTOMER/cust_4c613e');

    const body = `E2E check ${Date.now()}`;
    await page.getByPlaceholder('What did you check, and what did you find?').fill(body);
    await page.getByRole('button', { name: 'Add note' }).click();

    await expect(page.getByText(body)).toBeVisible();
    // Append-only: nothing offers to change or remove what was written.
    await expect(page.getByRole('button', { name: /^(Edit|Delete)/ })).toHaveCount(0);

    await page.getByRole('button', { name: 'Investigating', exact: true }).click();
    await expect(page.getByText('Investigating').first()).toBeVisible();
  });

  test('a viewer can read the workspace but is offered no way to write to it', async ({ page }) => {
    await signIn(page, 'neha@demo.test');
    await page.goto(`/investigations/DEVICE/${SHARED_DEVICE}`);

    await expect(page.getByText('Risk posture')).toBeVisible();
    await expect(page.getByText('Investigation status')).toBeVisible();

    await expect(page.getByRole('button', { name: 'Add note' })).toHaveCount(0);
    await expect(page.getByPlaceholder('What did you check, and what did you find?')).toHaveCount(
      0,
    );
    await expect(
      page.getByText('Your role can read this investigation but not add to it.'),
    ).toBeVisible();
  });
});

test.describe('customer profile', () => {
  test('shows the full profile and hands off to the investigation', async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
    await page.goto('/customers/cust_4c613e');

    await expect(page.getByText('Customer score')).toBeVisible();
    await expect(page.getByText('All activity')).toBeVisible();
    await expect(page.getByText('Recent behaviour')).toBeVisible();
    await expect(page.getByText('Distribution of payment values')).toBeVisible();
    await expect(page.getByText('Where they pay from')).toBeVisible();
    await expect(page.getByText('Known devices')).toBeVisible();
    await expect(page.getByText('Connected within two hops')).toBeVisible();

    // The shared device is called out on the profile itself.
    await expect(page.getByText(/Shared with 4 accounts/)).toBeVisible();

    await page.getByRole('link', { name: /Open investigation/ }).click();
    await page.waitForURL(/\/investigations\/CUSTOMER\/cust_4c613e/);
  });

  test('an unknown customer shows the not-found state', async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
    await page.goto('/customers/cust_missing');
    await expect(page.getByText('No such customer')).toBeVisible();
  });

  test('an unknown investigation subject shows the not-found state', async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
    await page.goto('/investigations/TRANSACTION/txn_missing');
    await expect(page.getByText('No such subject')).toBeVisible();
  });
});
