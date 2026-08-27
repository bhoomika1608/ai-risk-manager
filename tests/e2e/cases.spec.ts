import { expect, test, type Page } from '@playwright/test';
import { resetWorkflowState } from './global-setup';

/**
 * The Phase 8 path, walked end to end: an investigation becomes a case, the evidence is
 * frozen and hashed, a human records a decision, and the whole thing lands in an audit
 * trail with their name on it.
 *
 * These run with AI_ENABLED=false, which is the point: the loop that closes the product
 * is deterministic, and the recommendation is an aid to it rather than a dependency.
 */

const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'demo-analyst-2026';

/** The device shared across four accounts — scenario C, and the demo's centrepiece. */
const SHARED_DEVICE = 'dev_7f31';

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/(overview|transactions)/);
}

async function openCase(page: Page, reason: string): Promise<string> {
  await page.goto(`/investigations/DEVICE/${SHARED_DEVICE}`);
  await page.getByRole('button', { name: 'Promote to case' }).click();
  await page.getByLabel('Why does this need a decision?').fill(reason);
  await page.getByRole('button', { name: 'Open case and freeze evidence' }).click();
  await page.waitForURL(/\/cases\/CASE-/);

  const id = new URL(page.url()).pathname.split('/').pop();
  if (!id) throw new Error('no case id in the url');
  return id;
}

test.describe('the decision loop', () => {
  // Each test opens a case on the same subject, and one open case per subject is a rule
  // the product enforces. Clearing between tests keeps them independent of each other.
  test.beforeEach(async () => {
    await resetWorkflowState();
  });

  test('an investigation becomes a case with frozen, hashed evidence', async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
    const id = await openCase(
      page,
      'Four accounts share this device and were created within two days of each other.',
    );

    await expect(page.getByText(id)).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Frozen when this case was opened' }),
    ).toBeVisible();

    // The hash is shown in full, not hidden behind a tooltip — it is the proof.
    const body = await page.locator('body').innerText();
    expect(body).toMatch(/[0-9a-f]{64}/);
    expect(body).toContain('do not change when the underlying data is rescored');
  });

  test('recording a decision takes two deliberate clicks and lands in the audit trail', async ({
    page,
  }) => {
    await signIn(page, 'arjun@demo.test');
    await openCase(page, 'Shared-device cluster needs a decision on the record.');

    // Nothing is auto-focused, and no decision button is the page's primary action.
    const approve = page.getByRole('button', { name: 'Approve' });
    await expect(approve).toBeVisible();
    await expect(approve).not.toBeFocused();

    // The first click arms; it records nothing.
    await approve.click();
    await expect(page.getByLabel(/Rationale/)).toBeVisible();
    await expect(page.getByText('Decisions on this case')).toHaveCount(0);

    // The second, explicitly labelled click is what commits it.
    await page.getByRole('button', { name: 'Record approve in my name' }).click();

    await expect(page.getByText('Decisions on this case')).toBeVisible();
    const body = await page.locator('body').innerText();
    expect(body).toContain('Arjun');
    expect(body).toContain('Decision recorded');
    expect(body).toContain('Confirmed fraud');
  });

  test('a correction is a second decision; both stay visible', async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
    await openCase(page, 'A case that will be decided and then corrected.');

    await page.getByRole('button', { name: 'Approve' }).click();
    await page.getByRole('button', { name: 'Record approve in my name' }).click();
    await expect(page.getByText('Decisions on this case')).toBeVisible();

    await page.getByRole('button', { name: 'False positive' }).click();
    await page
      .getByLabel(/Rationale/)
      .fill('The billing addresses corroborate a shared household rather than a ring.');
    await page.getByRole('button', { name: 'Record false positive in my name' }).click();

    await expect(page.getByText('Superseded')).toBeVisible();
    const body = await page.locator('body').innerText();
    // Both decisions are on the page; nothing was edited away.
    expect(body).toContain('False positive');
    expect(body).toContain('Approve');
    expect(body).toContain('Decisions are never edited or deleted');
  });

  test('a false positive without a rationale cannot be submitted', async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
    await openCase(page, 'A case used to check that a rationale is genuinely required.');

    await page.getByRole('button', { name: 'False positive' }).click();
    const submit = page.getByRole('button', { name: 'Record false positive in my name' });
    await expect(submit).toBeDisabled();
    await expect(page.getByText('At least 10 characters.')).toBeVisible();

    await page.getByLabel(/Rationale/).fill('Shared household device.');
    await expect(submit).toBeEnabled();
  });

  test('a viewer can read a case but is offered no way to decide it', async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
    const id = await openCase(page, 'A case a viewer will be shown but cannot decide.');

    await page.request.post('/api/session/sign-out');
    await signIn(page, 'neha@demo.test');
    await page.goto(`/cases/${id}`);

    await expect(page.getByText('Frozen when this case was opened')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
    await expect(page.getByText(/cannot record decisions/)).toBeVisible();
  });

  test('the board lists the case under its status', async ({ page }) => {
    await signIn(page, 'arjun@demo.test');
    const id = await openCase(page, 'A case that should appear on the board under New.');

    await page.goto('/cases');
    await expect(page.getByRole('heading', { name: 'Decisions on the record' })).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(id) })).toBeVisible();
  });
});
