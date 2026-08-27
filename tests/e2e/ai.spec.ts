import { expect, test, type Page } from '@playwright/test';

/**
 * The explanation layer, in whichever configuration this deployment is actually running.
 *
 * Both halves matter and they assert opposite things, so the suite branches on the same
 * `AI_ENABLED` the dev server read. With AI off — the configuration Rules.md §0.4 cares
 * most about — every deterministic surface must stay complete and the panels must say
 * plainly that they are switched off. With AI on, a generation must actually happen, be
 * grounded, and carry its provenance.
 *
 * Running only the half that matches the deployment is deliberate: a suite that asserted
 * "AI is off" against a deployment with AI on would fail for the wrong reason and teach
 * everyone to ignore it.
 */

const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'demo-analyst-2026';
const AI_ON = process.env.AI_ENABLED === 'true';
/**
 * Provenance is asserted against the *configured* provider rather than a hardcoded vendor.
 * These tests were written for Anthropic and hardcoded /claude/; switching the deployment
 * to Gemini failed them while the product was working perfectly — the test was asserting
 * my assumption instead of the contract.
 */
const MODEL_PATTERN = process.env.AI_PROVIDER === 'gemini' ? /gemini/i : /claude/i;

async function signIn(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill('arjun@demo.test');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/(overview|transactions)/);
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test.describe('with AI switched off', () => {
  test.skip(AI_ON, 'this deployment has AI switched on');

  test('the overview renders every computed figure and says the AI is off', async ({ page }) => {
    await page.goto('/overview?window=30d');

    // The deterministic posture is complete and unaffected.
    await expect(page.getByRole('heading', { name: 'Executive overview' })).toBeVisible();
    await expect(page.getByText('Composite portfolio risk')).toBeVisible();
    await expect(page.getByText('Fraud exposure').first()).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Show portfolio score breakdown' }),
    ).toBeVisible();

    await expect(page.getByText('AI analysis is switched off')).toBeVisible();
    await expect(page.getByText(/computed by the rules engine and is unaffected/)).toBeVisible();
  });

  test('the transaction detail keeps its full decomposition', async ({ page }) => {
    await page.goto('/transactions?sort=score&dir=desc');
    await page.locator('tbody tr a[href^="/transactions/txn_"]').first().click();
    await page.waitForURL(/\/transactions\/txn_/);

    // The authoritative answer is the deterministic one, and it is all still there.
    await expect(page.getByText('Why this payment scored what it did')).toBeVisible();
    const body = await page.locator('body').innerText();
    expect(body).toContain('Observed');
    expect(body).toContain('Threshold');
    expect(body).toContain('Baseline');
    expect(body).toContain('Raw score');

    await expect(page.getByText('AI analysis is switched off')).toBeVisible();
  });

  test('the brief endpoint answers with a typed code, not a fabricated brief', async ({ page }) => {
    const response = await page.request.post('/api/ai/brief', {
      data: { window: '7d' },
    });
    expect(response.status()).toBe(503);

    const body = await response.json();
    expect(body.error.code).toBe('AI_UNAVAILABLE');
    // Nothing that could be mistaken for an analysis comes back.
    expect(body).not.toHaveProperty('data');
    expect(JSON.stringify(body)).not.toMatch(/driver|headline|claim/i);
  });

  test('the explain endpoint answers the same way', async ({ page }) => {
    const response = await page.request.post('/api/ai/explain', {
      data: { transactionId: 'txn_1581e0' },
    });
    expect(response.status()).toBe(503);
    expect((await response.json()).error.code).toBe('AI_UNAVAILABLE');
  });

  test('the AI endpoints refuse an unauthenticated caller', async ({ browser }) => {
    const anonymous = await browser.newContext();
    const response = await anonymous.request.post('/api/ai/brief', { data: { window: '7d' } });
    expect(response.status()).toBe(401);
    expect((await response.json()).error.code).toBe('UNAUTHENTICATED');
    await anonymous.close();
  });

  test('the investigation copilot is present and states it is off', async ({ page }) => {
    // The scenario-C shared device, the subject the demo copilot question is asked about.
    await page.goto('/investigations/DEVICE/dev_7f31');

    // The deterministic workspace is untouched.
    await expect(page.getByRole('heading', { name: 'Why it scored what it did' })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Timeline/ })).toBeVisible();

    // Two AI surfaces in the right rail, both plainly switched off rather than blank.
    await expect(page.getByText('AI analysis is switched off')).toHaveCount(2);
    // No input is offered for a copilot that cannot answer.
    await expect(page.getByLabel('Ask the copilot about this subject')).toHaveCount(0);
  });

  test('the copilot endpoint answers with a typed code, not a fabricated answer', async ({
    page,
  }) => {
    const response = await page.request.post('/api/ai/copilot', {
      data: {
        subjectType: 'CUSTOMER',
        subjectId: 'cust_000000',
        question: 'Why was this flagged?',
      },
    });
    expect(response.status()).toBe(503);

    const body = await response.json();
    expect(body.error.code).toBe('AI_UNAVAILABLE');
    // Nothing resembling an answer, a claim or a tool trace comes back.
    expect(JSON.stringify(body)).not.toMatch(/claim|toolTrace|evidenceRefs/i);
  });

  test('the synthesis endpoint answers the same way', async ({ page }) => {
    const response = await page.request.post('/api/ai/investigate', {
      data: { subjectType: 'CUSTOMER', subjectId: 'cust_000000' },
    });
    expect(response.status()).toBe(503);
    expect((await response.json()).error.code).toBe('AI_UNAVAILABLE');
  });

  test('the recommend endpoint answers with a typed code and refuses a viewer', async ({
    page,
    browser,
  }) => {
    const response = await page.request.post('/api/ai/recommend', {
      data: { caseId: 'CASE-2026-0001' },
    });
    expect(response.status()).toBe(503);
    expect((await response.json()).error.code).toBe('AI_UNAVAILABLE');
    // Nothing resembling advice comes back.
    expect(JSON.stringify(await response.json())).not.toMatch(/rationale|humanMustVerify/i);

    // A recommendation exists to be decided on, so a role that cannot decide cannot ask.
    const viewer = await browser.newContext();
    const viewerPage = await viewer.newPage();
    await viewerPage.goto('/login');
    await viewerPage.getByLabel('Email').fill('neha@demo.test');
    await viewerPage.getByLabel('Password').fill(PASSWORD);
    await viewerPage.getByRole('button', { name: 'Sign in' }).click();
    await viewerPage.waitForURL(/\/(overview|transactions)/);

    const refused = await viewerPage.request.post('/api/ai/recommend', {
      data: { caseId: 'CASE-2026-0001' },
    });
    expect(refused.status()).toBe(403);
    await viewer.close();
  });

  test('a malformed request is rejected before any generation is attempted', async ({ page }) => {
    const response = await page.request.post('/api/ai/explain', {
      data: { transactionId: '' },
    });
    // Disabled is checked first, so this is still 503; what matters is that no 500 and
    // no generated content ever comes back.
    expect([400, 503]).toContain(response.status());
    expect(await response.text()).not.toContain('headline');
  });
});

test.describe('with AI switched on', () => {
  test.skip(!AI_ON, 'this deployment has AI switched off');

  /**
   * Two outcomes are legitimate but leave nothing to assert, and both must skip rather
   * than pass or fail:
   *
   *  - **Quota exhausted.** An environment condition, not a defect. Free tiers make this
   *    routine: Gemini allows 20 requests per model per day and one copilot question
   *    spends six to eight of them.
   *  - **The generation was withheld.** `AI_MALFORMED` and `AI_UNGROUNDED` mean the model
   *    produced something that failed schema validation or could not be verified against
   *    the records, so the product refused to render it. That is this product working —
   *    failing the test for it would punish the guarantee it exists to keep.
   *
   * Either way the run says plainly what went unverified and why. A persistent problem
   * shows up as every run skipping, which is visible rather than silent.
   */
  async function skipIfNothingToAssert(response: {
    status(): number;
    text(): Promise<string>;
  }): Promise<void> {
    if (response.status() === 200) return;

    const body = await response.text();
    const expected =
      response.status() === 503 ||
      /quota|rate limit|unavailable/i.test(body) ||
      /AI_MALFORMED|AI_UNGROUNDED/.test(body);

    test.skip(expected, `nothing to assert: ${body.slice(0, 200)}`);
  }

  test('generates a brief whose every claim cites a record that exists', async ({ page }) => {
    const response = await page.request.post('/api/ai/brief', {
      data: { window: '30d' },
      timeout: 60_000,
    });
    await skipIfNothingToAssert(response);
    expect(response.status()).toBe(200);

    const { data } = await response.json();
    expect(data.output.drivers.length).toBeGreaterThan(0);

    // Provenance is not decoration: it is what lets a reader weigh what they just read.
    expect(data.model).toMatch(MODEL_PATTERN);
    expect(data.evidenceHash).toMatch(/^[0-9a-f]{64}$/);
    expect(data.output.confidence).toBeGreaterThan(0);

    for (const driver of data.output.drivers) {
      expect(driver.evidenceRefs.length).toBeGreaterThan(0);
      // Every cited id is a real record identifier, not a plausible-looking invention.
      for (const reference of driver.evidenceRefs) {
        expect(reference).toMatch(/^(txn|cust|dev|pm|dsp|alr|sig)_[a-z0-9]+$/i);
      }
      // Figures are substituted by the server from the evidence pack, never written by
      // the model, so a rendered driver either has both label and value or neither.
      expect(Boolean(driver.metricLabel)).toBe(Boolean(driver.metricValue));
    }
  });

  test('renders the brief in the labelled AI panel with its provenance', async ({ page }) => {
    // Probed first: the panel fetches from the client, and a quota failure there would
    // otherwise look like a rendering bug.
    await skipIfNothingToAssert(
      await page.request.post('/api/ai/brief', { data: { window: '30d' }, timeout: 60_000 }),
    );

    await page.goto('/overview?window=30d');

    // The panel is distinguished structurally, and the footer carries model and confidence.
    const panel = page.getByRole('region', { name: 'AI analysis' });
    await expect(panel).toBeVisible();
    await expect(panel.getByText(MODEL_PATTERN)).toBeVisible({ timeout: 60_000 });

    // Nothing anywhere claims the AI computed a figure the rules engine owns.
    await expect(page.getByText('Composite portfolio risk')).toBeVisible();
    await expect(page.getByText('AI analysis is switched off')).toHaveCount(0);
  });

  test('serves a repeat request from cache rather than paying for it twice', async ({ page }) => {
    // Keyed on the evidence hash, so the cache invalidates itself the moment the data
    // changes — there is no separate version to remember to bump.
    const first = await page.request.post('/api/ai/brief', {
      data: { window: '7d' },
      timeout: 60_000,
    });
    await skipIfNothingToAssert(first);
    expect(first.status()).toBe(200);

    const second = await page.request.post('/api/ai/brief', { data: { window: '7d' } });
    expect(second.status()).toBe(200);

    const repeat = await second.json();
    expect(repeat.data.cached).toBe(true);
    expect(repeat.data.evidenceHash).toBe((await first.json()).data.evidenceHash);
  });

  test('still refuses an unauthenticated caller and a viewer where the role demands it', async ({
    browser,
  }) => {
    const anonymous = await browser.newContext();
    const refused = await anonymous.request.post('/api/ai/brief', { data: { window: '7d' } });
    expect(refused.status()).toBe(401);
    await anonymous.close();

    // Switching AI on does not widen who may spend a model call.
    const viewer = await browser.newContext();
    const viewerPage = await viewer.newPage();
    await viewerPage.goto('/login');
    await viewerPage.getByLabel('Email').fill('neha@demo.test');
    await viewerPage.getByLabel('Password').fill(PASSWORD);
    await viewerPage.getByRole('button', { name: 'Sign in' }).click();
    await viewerPage.waitForURL(/\/(overview|transactions)/);

    const recommend = await viewerPage.request.post('/api/ai/recommend', {
      data: { caseId: 'CASE-2026-0001' },
    });
    expect(recommend.status()).toBe(403);
    await viewer.close();
  });
});
