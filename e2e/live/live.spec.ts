/**
 * Live mode in a real browser against the local AWS mock (see playwright.live.config.ts).
 * State-changing tests use the fixture shipment AU900001, never the documented AU938472/AU938473 cases.
 */
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const MOCK = `http://127.0.0.1:${process.env.E2E_MOCK_PORT ?? 4599}`;
const PW = {
  all: 'Synthetic-AllRoles-1!',
  customer: 'Synthetic-Customer-1!',
  agent: 'Synthetic-Agent-1!',
  admin: 'Synthetic-Admin-1!',
  lead: 'Synthetic-Lead-1!',
  newpw: 'Temporary-Pass-1!',
};

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__mock/reset`);
});
/** App alerts only (Next.js's route announcer also has role="alert"). */
const alert = (page: Page) => page.locator('[role="alert"]:not(#__next-route-announcer__)');
const stats = async (page: Page) =>
  (await (await page.request.get(`${MOCK}/__mock/stats`)).json()) as { refresh: number; revoked: number; apiCalls: string[] };

type RoleLabel = 'Customer' | 'Support Agent' | 'Operations Lead' | 'Administrator';
/** Sign in with Cognito. There's no role picker: roles come from the verified groups after sign-in. */
async function signIn(page: Page, email: string, password: string, next?: string) {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
/** Multi-group accounts choose where to start from the roles their groups grant. */
async function chooseRole(page: Page, role: RoleLabel) {
  await page
    .getByRole('group', { name: 'Your roles' })
    .getByRole('button', { name: new RegExp(`^${role}`) })
    .click();
}
async function signInStaff(page: Page, email: string, password: string) {
  await signIn(page, email, password);
  await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
  await page.getByLabel('Code from your authenticator app').fill('123456');
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
}

test.describe('signed out', () => {
  test('protected pages redirect to the branded login, and the API refuses anonymous calls', async ({ page }) => {
    // Opening the app with no session goes straight to the Cognito sign-in page.
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
    await page.goto('/support');
    await expect(page).toHaveURL(/\/login\?next=%2Fsupport/);
    await page.goto('/track/AU938472');
    await expect(page).toHaveURL(/\/login\?next=%2Ftrack%2FAU938472/);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await page.goto('/ops/cases');
    await expect(page).toHaveURL(/\/login\?next=%2Fops%2Fcases/);
    const r = await page.request.get('/api/v1/shipments/AU938472');
    expect(r.status()).toBe(401);
    expect((await r.json()).error.code).toBe('UNAUTHENTICATED');
    expect((await stats(page)).apiCalls).toEqual([]);
  });

  test('sign-in endpoints require the CSRF header', async ({ page }) => {
    const r = await page.request.post('/api/auth/login', { data: { email: 'customer@example.test', password: PW.customer } });
    expect(r.status()).toBe(403);
  });

  test('wrong passwords and unknown users get the same message', async ({ page }) => {
    await signIn(page, 'customer@example.test', 'not-the-password');
    const msg = await alert(page).innerText();
    await signIn(page, 'nobody@example.test', 'not-the-password');
    await expect(alert(page)).toHaveText(msg);
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe('customer', () => {
  test('signs in, returns to the requested page and sees live shipment, timeline and cases', async ({ page, context }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938472');
    await expect(page).toHaveURL(/\/track\/AU938472$/);
    await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
    await expect(page.locator('.summary').getByText('In transit')).toBeVisible();
    await expect(page.locator('.summary').getByText('Not provided').first()).toBeVisible();
    await expect(page.getByText('Arrived at sorting facility')).toBeVisible();
    const cases = page.locator('section', { has: page.getByRole('heading', { name: 'Your cases' }) });
    await expect(cases.getByText('LR-a45e90e6c95e')).toBeVisible();
    await expect(cases.getByText('Escalation requested').first()).toBeVisible();
    await expect(cases.getByRole('button', { name: 'Escalation requested' })).toBeDisabled();
    // Existing documented case: no "open investigation" button while it's open.
    await expect(cases.getByRole('button', { name: 'Open an investigation' })).toHaveCount(0);

    const cookies = await context.cookies();
    const session = cookies.filter((c) => c.name.startsWith('lr_session.'));
    expect(session.length).toBeGreaterThan(0);
    expect(session.every((c) => c.httpOnly && c.sameSite === 'Lax')).toBe(true);
    expect(await page.evaluate(() => document.cookie)).not.toContain('lr_session');
    expect(await page.content()).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}\./); // no JWT in the page
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations).toEqual([]);
  });

  test('opens an investigation on the fixture shipment, then requests redelivery and escalation once each', async ({ page }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU900001');
    const card = page.locator('section', { has: page.getByRole('heading', { name: 'Your cases' }) });
    await expect(card.getByText('No cases for this shipment yet.')).toBeVisible();
    await card.getByRole('button', { name: 'Open an investigation' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Open a delivery investigation?')).toBeVisible();
    await dialog.getByRole('button', { name: 'Confirm' }).click();
    await expect(card.getByRole('status')).toContainText(/Investigation opened · LR-[0-9a-f]{12}/);
    await expect(card.locator('.prov.live')).toHaveText(/Confirmed/);
    await expect(card.getByText('Investigation open').first()).toBeVisible();
    await expect(card.getByRole('button', { name: 'Open an investigation' })).toHaveCount(0);

    // Duplicate prevention: a second create returns the existing case (backend 409).
    const dup = await page.request.post('/api/v1/cases', {
      headers: { 'x-requested-with': 'logiresolve', 'idempotency-key': 'dup-test-0001' },
      data: { shipmentId: 'AU900001', reason: 'again' },
    });
    const dupBody = await dup.json();
    expect(dupBody.ok).toBe(true);
    expect(dupBody.data.existing).toBe(true);

    await card.getByRole('button', { name: 'Request redelivery' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
    await expect(card.getByRole('status')).toContainText('Redelivery requested');
    await expect(card.getByRole('button', { name: 'Redelivery requested' })).toBeDisabled();

    await card.getByRole('button', { name: 'Request escalation' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
    await expect(card.getByRole('status')).toContainText('Escalation requested');
    await expect(card.getByRole('button', { name: 'Escalation requested' })).toBeDisabled();

    const calls = (await stats(page)).apiCalls;
    expect(calls.filter((c) => c === 'POST /cases/investigation')).toHaveLength(2);
    expect(calls.filter((c) => /^POST \/cases\/LR-[0-9a-f]+\/redelivery$/.test(c))).toHaveLength(1);
    expect(calls.filter((c) => /^POST \/cases\/LR-[0-9a-f]+\/escalate$/.test(c))).toHaveLength(1);
  });

  test('a repeated request is rejected with a clear message (409)', async ({ page }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938473');
    await expect(page.getByRole('heading', { name: 'AU938473' })).toBeVisible();
    const r = await page.request.post('/api/v1/cases/LR-a6761f972d71/redelivery-request', {
      headers: { 'x-requested-with': 'logiresolve', 'idempotency-key': 'repeat-redelivery-01' },
      data: {},
    });
    expect(r.status()).toBe(409);
    expect((await r.json()).error.message).toBe('A redelivery has already been requested for this case.');
    const card = page.locator('section', { has: page.getByRole('heading', { name: 'Your cases' }) });
    await expect(card.getByRole('button', { name: 'Redelivery requested' })).toBeDisabled();
  });

  test('assistant replies conversationally: no email framing, SOP codes, movement claims or repeated records', async ({ page }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938472');
    const panel = page.locator('#assistant');
    // The header shows the open case as a labelled badge.
    await expect(panel.locator('.as-case')).toHaveText('Case LR-a45e90e6c95e');
    await page.getByLabel('Message the shipment assistant').fill('What is my shipment and investigation status?');
    await page.getByRole('button', { name: 'Send' }).click();
    const bubble = panel.locator('.msg-ai .bubble').first();
    await expect(bubble).toHaveText(
      'Your shipment AU938472 is in transit. An Express parcel with no scan for over 24 hours can be investigated. Your parcel hasn’t had a tracking update since it reached the facility.',
    );
    for (const gone of [
      'Dear Customer',
      'Thank you for reaching out',
      'Best regards',
      'SOP-001',
      'Support Team',
      'check your case status',
      'get_demo_shipment',
      'thinking',
    ])
      await expect(panel).not.toContainText(gone);
    // Records sit in one collapsed Details section, not under the answer.
    const details = panel.locator('.msg-details').first();
    await expect(details).not.toHaveAttribute('open', /.*/);
    await expect(details.locator('summary')).toContainText('1 case');
    await details.locator('summary').click();
    await expect(details.locator('.case-chip')).toContainText('LR-a45e90e6c95e');
    await expect(details.locator('.case-chip .pill')).toHaveText('Escalation requested');
    await expect(details.locator('.case-chip .pill')).toHaveClass(/warn/);
    await expect(details).toContainText('AI answer from the LogiResolve agent');
    await expect(panel.getByText('Proposed action')).toHaveCount(0);
  });

  test('chat: loading state, retry after a failure, several messages and delivery-date answers', async ({ page }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938472');
    const panel = page.locator('#assistant');
    const ask = async (q: string) => {
      await page.getByLabel('Message the shipment assistant').fill(q);
      await page.getByRole('button', { name: 'Send' }).click();
    };
    // Loading: the checking indicator shows while the agent works.
    await ask('SLOW where is it?');
    await expect(panel.getByLabel('The assistant is checking')).toBeVisible();
    await expect(panel.locator('.msg-ai .bubble')).toHaveCount(1);
    await expect(panel.getByLabel('The assistant is checking')).toHaveCount(0);
    // A failure offers Try again; the retry succeeds and the error is replaced by an answer.
    await ask('FAILONCE what now?');
    await expect(panel.locator('[role="alert"]')).toContainText('The LogiResolve API returned an error (502)');
    await panel.getByRole('button', { name: 'Try again' }).click();
    await expect(panel.locator('.msg-ai .bubble')).toHaveCount(2);
    // A delivery-date question is answered from the record, with no invented date.
    await ask('When will it arrive?');
    await expect(panel.locator('.msg-ai .bubble')).toHaveCount(3);
    const eta = panel.locator('.msg-ai .bubble').nth(2);
    await expect(eta).toContainText('doesn’t include an expected delivery date');
    await expect(eta).toContainText('hasn’t had a tracking update for 54 hours');
    await expect(eta).toContainText('has an escalation request on file');
    // Three answers, three user messages, and every record section still collapsed.
    await expect(panel.locator('.msg-user')).toHaveCount(4);
    await expect(panel.locator('.msg-details[open]')).toHaveCount(0);
  });

  test('chat on a phone: bubbles, details and the composer fit the screen', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938472');
    await page.getByLabel('Message the shipment assistant').fill('What is my shipment and investigation status?');
    await page.getByRole('button', { name: 'Send' }).click();
    const panel = page.locator('#assistant');
    await expect(panel.locator('.msg-ai .bubble')).toHaveCount(1);
    await panel.locator('.msg-details summary').click();
    for (const sel of ['.msg-ai .bubble', '.msg-details', '.case-chip', '.as-form', '.as-case']) {
      const b = (await panel.locator(sel).first().boundingBox())!;
      expect(b.x, sel).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, sel).toBeLessThanOrEqual(375);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test('tracking history: populated, other field formats, genuinely empty, failed and denied are told apart', async ({ page }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938472');
    const tl = page.locator('section', { has: page.getByRole('heading', { name: 'Tracking history' }) });
    await expect(tl.locator('.tl:not(.gapnote)')).toHaveCount(2);
    await expect(tl.getByText('Arrived at sorting facility')).toBeVisible();
    // { items }, DynamoDB-typed values, status-only, SK-dated and undated events are all kept, newest first.
    await page.goto('/track/AU900002');
    await expect(tl.locator('.tl')).toHaveCount(4);
    await expect(tl.locator('.tl h4')).toHaveText(['Arrived at facility', 'Picked up', 'Label created', 'Customs check passed']);
    await expect(tl.getByText('Brisbane QLD')).toBeVisible();
    await expect(tl.getByText('Time not recorded')).toBeVisible();
    // Service level recorded under another name is read, not defaulted.
    await expect(page.locator('.kv')).toContainText('Express');
    // Genuinely empty.
    await page.goto('/track/AU900003');
    await expect(tl.getByText('No tracking scans recorded yet')).toBeVisible();
    // Failed request: the page still loads; only the timeline says it's unavailable, with a retry.
    await page.goto('/track/AU900004');
    await expect(page.getByRole('heading', { name: 'AU900004' })).toBeVisible();
    await expect(tl.getByText('Tracking history unavailable')).toBeVisible();
    await expect(tl.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(tl.getByText('No tracking scans recorded yet')).toHaveCount(0);
  });

  test('AU938472 / LR-a45e90e6c95e: case page, tracking page and overview agree, with nothing invented', async ({ page }) => {
    await signIn(page, 'all@example.test', PW.all);
    await chooseRole(page, 'Operations Lead');
    await expect(page).toHaveURL(/\/ops$/);
    await page.goto('/ops/cases/LR-a45e90e6c95e');
    await expect(page.getByRole('heading', { name: 'LR-a45e90e6c95e' })).toBeVisible();
    await expect(page.locator('.cd-head')).not.toContainText(/P[123] ·/);
    await expect(page.getByText('Sentiment not tracked')).toBeVisible();
    await expect(page.getByText('Case summary')).toBeVisible();
    await expect(page.getByText('Record-based summary from the AWS case and shipment records')).toBeVisible();
    // File uploads aren't part of this release: no attachments section in live mode.
    await expect(page.getByRole('heading', { name: 'Attachments' })).toHaveCount(0);
    await expect(page.getByText('Attach a file')).toHaveCount(0);
    for (const banned of ['Rule-based demo summary', 'AI case summary', 'Neutral', 'On track', 'P3 · Low'])
      await expect(page.getByText(banned, { exact: true })).toHaveCount(0);
    const customer = page.locator('section', { has: page.getByRole('heading', { name: 'Customer' }) });
    await expect(customer).toContainText('Express'); // the shipment's recorded service level
    await expect(customer).toContainText('In transit'); // the shipment's recorded status
    await expect(customer).toContainText('Not assessed'); // no expected delivery date → no "On track"
    await expect(customer).toContainText('Sydney Parcel Facility'); // last scan from the shipment record
    // Same status on the tracking page and the overview.
    await page.goto('/track/AU938472');
    await expect(page.getByText('Escalation requested').first()).toBeVisible();
    await expect(page.locator('.kv')).toContainText('Express');
    await page.goto('/ops');
    await expect(page.locator('[data-row="LR-a45e90e6c95e"]').first()).toContainText('Escalation requested');
  });

  test('assistant proposals need the customer’s confirmation before anything is written', async ({ page }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU900001');
    await page.getByLabel('Message the shipment assistant').fill('Why hasn’t my tracking updated?');
    await page.getByRole('button', { name: 'Send' }).click();
    const panel = page.locator('#assistant');
    await expect(panel.getByText('Proposed action')).toBeVisible();
    await expect(panel.getByText(/Suggested by LogiResolve rules/)).toBeVisible();
    expect((await stats(page)).apiCalls.filter((c) => c.startsWith('POST /cases'))).toEqual([]);
    await panel.getByRole('button', { name: 'Yes, open a delivery investigation' }).click();
    await expect(panel.locator('.done-card')).toContainText(/LR-[0-9a-f]{12}/);
    await expect(panel.locator('.done-card .prov.live')).toHaveText(/Confirmed/);
  });

  test('assistant and API failures are shown without leaking backend details', async ({ page }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938472');
    await page.getByLabel('Message the shipment assistant').fill('FAIL500 please');
    await page.getByRole('button', { name: 'Send' }).click();
    const err = page.locator('#assistant [role="alert"]');
    await expect(err).toContainText('The LogiResolve API returned an error (502)');
    await expect(err).not.toContainText('arn:aws');
    await page.goto('/track/AU999500');
    await expect(alert(page)).toContainText('Couldn’t load tracking');
    await page.goto('/track/AU999504');
    await expect(alert(page)).toContainText('timed out', { timeout: 15_000 });
  });

  test('cannot see another customer’s shipment or case', async ({ page }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938999');
    await expect(page).toHaveURL(/\/track\/AU938999$/);
    await expect(alert(page)).toContainText('The service denied access to this shipment');
    const r = await page.request.get('/api/v1/cases/LR-0th3rcu5t0m/summary');
    expect(r.status()).toBe(403);
    await page.goto('/ops');
    await expect(alert(page)).toContainText('isn’t in a staff group');
  });

  test('ignores off-site redirects after sign-in', async ({ page }) => {
    await signIn(page, 'customer@example.test', PW.customer, '//evil.example/steal');
    await expect(page).toHaveURL(/localhost:\d+\/$/);
  });

  test('refreshes the session before the ID token expires', async ({ page }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938472');
    await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
    const before = (await stats(page)).refresh;
    // Mock tokens last 125 s; the proxy refreshes when under 120 s remain.
    await page.waitForTimeout(6_000);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
    expect((await stats(page)).refresh).toBeGreaterThan(before);
  });

  test('sign out revokes the refresh token and ends the session', async ({ page, context }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938472');
    await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
    await page.getByRole('button', { name: /account menu/ }).click();
    await page.getByText('Account details').click();
    await expect(page.getByText(/Cognito groups: logiresolve-customers/)).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login\?reason=signed-out/);
    await expect(page.getByText('You’ve signed out.')).toBeVisible();
    expect((await stats(page)).revoked).toBe(1);
    expect((await context.cookies()).filter((c) => c.name.startsWith('lr_session.'))).toEqual([]);
    await page.goto('/track/AU938472');
    await expect(page).toHaveURL(/\/login\?next=/);
  });

  test('a tampered session cookie is rejected', async ({ page, context }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938472');
    await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
    const c = (await context.cookies()).find((x) => x.name === 'lr_session.0')!;
    await context.addCookies([{ ...c, value: c.value.slice(0, -4) + 'AAAA' }]);
    await page.goto('/track/AU938472');
    await expect(page).toHaveURL(/\/login\?next=.*reason=expired/);
  });

  test('an expired session after page load redirects to login and preserves the tracking destination', async ({ page, context }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938472');
    await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
    await context.clearCookies();
    await page.getByPlaceholder('Ask about this shipment').fill('Where is my parcel?');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page).toHaveURL(/\/login\?next=%2Ftrack%2FAU938472&reason=expired/);
    await expect(page.getByRole('button', { name: /account menu/ })).toHaveCount(0);
    await page.getByLabel('Email').fill('customer@example.test');
    await page.getByLabel('Password', { exact: true }).fill(PW.customer);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/track\/AU938472$/);
    await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
  });

  test('signing out in another tab updates the current tab', async ({ page, context }) => {
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938472');
    await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
    const other = await context.newPage();
    await other.goto('/track/AU938472');
    await other.getByRole('button', { name: /account menu/ }).click();
    await other.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login\?next=%2Ftrack%2FAU938472/);
    await expect(page.getByRole('button', { name: /account menu/ })).toHaveCount(0);
  });

  test('works at phone width without horizontal scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/login');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await signIn(page, 'customer@example.test', PW.customer, '/track/AU938472');
    await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe('account flows', () => {
  test('forced password change on first sign-in', async ({ page }) => {
    await signIn(page, 'newpw@example.test', PW.newpw);
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
    await page.getByLabel('New password', { exact: true }).fill('A-Brand-New-Password-1');
    await page.getByLabel('Confirm new password').fill('A-Brand-New-Password-1');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page).toHaveURL(/localhost:\d+\/$/);
    await expect(page.getByRole('button', { name: /account menu/ })).toBeVisible();
  });

  test('forgot password sends a code and resets the password', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await page.getByLabel('Email').fill('customer@example.test');
    await page.getByRole('button', { name: 'Send reset code' }).click();
    await expect(page.getByRole('status')).toContainText('If that email has an account');
    await page.getByLabel('Reset code', { exact: true }).fill('654321');
    await page.getByLabel('New password', { exact: true }).fill('Another-New-Password-2');
    await page.getByLabel('Confirm new password').fill('Another-New-Password-2');
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByRole('status')).toContainText('Password changed');
    await page.getByLabel('Password', { exact: true }).fill('Another-New-Password-2');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('button', { name: /account menu/ })).toBeVisible();
  });
});

test.describe('staff', () => {
  test('agent signs in with MFA as Support Agent and works on live staff data', async ({ page }) => {
    await signIn(page, 'agent@example.test', PW.agent);
    await page.getByLabel('Code from your authenticator app').fill('000000');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(alert(page)).toContainText('That code isn’t right');
    await page.getByLabel('Code from your authenticator app').fill('123456');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page).toHaveURL(/\/ops$/);
    await expect(page.getByRole('note')).toContainText('Live AWS data');
    await expect(page.getByRole('button', { name: /Test Agent.*account menu/ })).toBeVisible();
    // Support agents get the case queue but not the operations summary (checked by the BFF and the staff Lambda).
    await expect(page.getByText('The operations summary is limited to operations leads and administrators')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Active cases' })).toBeVisible();
    expect((await page.request.get('/api/v1/metrics/operations')).status()).toBe(403);
    await expect(page.getByText('Jordan Lee')).toHaveCount(0);
    // Case queue from GET /staff/cases (real records, no demo IDs).
    await page.goto('/ops/cases');
    await expect(page.getByText('LR-a45e90e6c95e').first()).toBeVisible();
    await expect(page.getByText('Escalation requested').first()).toBeVisible();
    await expect(page.getByText(/C-83\d{3}/)).toHaveCount(0);
    await page.goto('/ops/cases/LR-a45e90e6c95e');
    await expect(page.getByText('Assignment, priority and SLA aren’t recorded by the AWS backend')).toBeVisible();
    // No staff case API: no Escalate / Resolve / Assign / note controls that would fail.
    for (const name of ['Escalate', 'Resolve', 'Assign', 'Add note'])
      await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
    await expect(page.getByText('Staff case actions aren’t available in AWS yet')).toBeVisible();
    await expect(page.getByText('No tracking scan for more than 24 hours').first()).toBeVisible();
    // Monitoring from GET /staff/shipments.
    await page.goto('/ops/monitor');
    await expect(page.getByText('AU938472').first()).toBeVisible();
    // Staff read a customer's tracking page through the staff API.
    await page.goto('/track/AU938472');
    await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
    await expect(page.getByText('Cases for this shipment')).toBeVisible();
    // Role limits still apply, and the contact centre has no AWS API.
    await page.goto('/ops/analytics');
    await expect(alert(page)).toContainText('can’t view analytics');
    // Workspace: live case queue and lookup; Amazon Connect is labelled as not deployed.
    await page.goto('/ops/agent');
    await expect(page.getByRole('heading', { name: 'Open cases' })).toBeVisible();
    await expect(page.getByText('Not deployed')).toBeVisible();
    const calls = (await stats(page)).apiCalls;
    expect(calls).toEqual(expect.arrayContaining(['GET /staff/cases', 'GET /staff/shipments', 'GET /staff/shipments/AU938472']));
    expect(calls).not.toContain('GET /staff/summary');
  });

  test('roles come only from Cognito groups: a requested role the groups don’t grant is refused', async ({ page }) => {
    // The login API still accepts an optional role; the server refuses it and revokes the new tokens.
    const r = await page.request.post('/api/auth/login', {
      headers: { 'x-requested-with': 'logiresolve' },
      data: { email: 'customer@example.test', password: PW.customer, role: 'admin' },
    });
    expect(r.status()).toBe(403);
    expect((await r.json()).message).toContain('isn’t in the logiresolve-administrators group');
    expect((await stats(page)).revoked).toBe(1);
    // A single-role customer goes straight in, with no role choice and no role switcher.
    // And customers can't reach staff APIs through the BFF.
    await signIn(page, 'customer@example.test', PW.customer);
    await expect(page).toHaveURL(/localhost:\d+\/$/);
    await page.getByRole('button', { name: /account menu/ }).click();
    await expect(page.getByRole('group', { name: 'Switch role' })).toHaveCount(0);
    for (const path of ['/ops', '/ops/cases', '/ops/admin']) {
      await page.goto(path);
      await expect(alert(page)).toContainText('staff');
    }
    expect((await page.request.get('/api/v1/cases')).status()).toBe(403);
    expect((await page.request.get('/api/v1/metrics/operations')).status()).toBe(403);
    expect(
      (await page.request.post('/api/auth/role', { headers: { 'x-requested-with': 'logiresolve' }, data: { role: 'admin' } })).status(),
    ).toBe(403);
  });

  test('one user in all four groups signs in as each role and switches securely', async ({ page }) => {
    await signIn(page, 'all@example.test', PW.all);
    // Only the four roles the token's groups grant are offered.
    await expect(page.getByRole('group', { name: 'Your roles' }).getByRole('button')).toHaveCount(4);
    await chooseRole(page, 'Operations Lead');
    await expect(page).toHaveURL(/\/ops$/);
    await expect(page.locator('.live-strip')).toContainText('Signed in as Operations Lead');
    await page.goto('/ops/analytics');
    await expect(page.getByText('Escalation requested').first()).toBeVisible();
    // Switch to Customer from the profile menu.
    await page.getByRole('button', { name: /account menu/ }).click();
    await page.getByRole('group', { name: 'Switch role' }).getByRole('button', { name: 'Customer' }).click();
    await expect(page).toHaveURL(/localhost:\d+\/$/);
    await page.goto('/track/AU938472');
    await expect(page.getByRole('heading', { name: 'Your cases' })).toBeVisible();
    await page.goto('/ops');
    await expect(alert(page)).toContainText('staff');
    // Switch to Administrator.
    await page.goto('/');
    await page.getByRole('button', { name: /account menu/ }).click();
    await page.getByRole('group', { name: 'Switch role' }).getByRole('button', { name: 'Administrator' }).click();
    await expect(page).toHaveURL(/\/ops$/);
    await page.goto('/ops/admin');
    await expect(page.getByRole('heading', { name: 'AWS connections' })).toBeVisible();
    await expect(page.getByText('logiresolve-customers, logiresolve-support-agents').first()).toBeVisible();
    // Support Agent: analytics is off-limits even though the token has more groups.
    await page.getByRole('button', { name: /account menu/ }).click();
    await page.getByRole('group', { name: 'Switch role' }).getByRole('button', { name: 'Support Agent' }).click();
    await expect(page.locator('.live-strip')).toContainText('Signed in as Support Agent');
    await page.goto('/ops/analytics');
    await expect(alert(page)).toContainText('can’t view analytics');
    expect((await page.request.get('/api/v1/metrics/analytics')).status()).toBe(403);
    await page.getByRole('button', { name: /account menu/ }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login\?reason=signed-out/);
  });

  test('a multi-role user chooses the customer role before returning to tracking', async ({ page }) => {
    await signIn(page, 'all@example.test', PW.all, '/track/AU938472');
    await expect(page.getByRole('group', { name: 'Your roles' }).getByRole('button')).toHaveCount(4);
    await chooseRole(page, 'Customer');
    await expect(page).toHaveURL(/\/track\/AU938472$/);
    await expect(page.getByRole('heading', { name: 'Your cases' })).toBeVisible();
  });

  test('admin signs in with MFA as Administrator; sign out from the profile menu', async ({ page }) => {
    await signInStaff(page, 'admin@example.test', PW.admin);
    await expect(page).toHaveURL(/\/ops$/);
    await page.goto('/ops/admin');
    await expect(page.getByRole('heading', { name: 'Admin' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Demo/ })).toHaveCount(0);
    // Statuses are evidence: Cognito verified the token; the staff API answered GET /staff/summary just now.
    const conn = page.locator('section.card', { has: page.getByRole('heading', { name: 'AWS connections' }) });
    await expect(conn.locator('.pill', { hasText: 'Verified' })).toBeVisible();
    await expect(conn.locator('.pill', { hasText: 'Responded' })).toBeVisible();
    await expect(conn.getByText(/returned \d+ shipments and \d+ cases/)).toBeVisible();
    await expect(page.getByText('No AWS API: shown as “Not connected”').first()).toBeVisible();
    await page.getByRole('button', { name: /account menu/ }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login\?reason=signed-out/);
    await page.goto('/ops');
    await expect(page).toHaveURL(/\/login\?next=%2Fops/);
  });

  test('operations lead: every dashboard figure, nav item and console function works on live data', async ({ page }) => {
    await signIn(page, 'lead@example.test', PW.lead);
    await expect(page).toHaveURL(/\/ops$/);
    // Overview: figures from GET /staff/summary; untracked measures say so instead of 0 / 100% / "Healthy".
    const summary = (await (await page.request.get('/api/v1/metrics/operations')).json()) as {
      data: { openCases: number; summary: { shipments: number; cases: number } };
    };
    const stat = (label: string) => page.locator('.metric', { has: page.locator('.eyebrow', { hasText: label }) });
    await expect(stat('Open cases').locator('.v')).toHaveText(String(summary.data.openCases));
    await expect(stat('Open cases')).toContainText(`of ${summary.data.summary.cases} cases in AWS`);
    await expect(stat('Shipments').locator('.v')).toHaveText(String(summary.data.summary.shipments));
    await expect(stat('AI resolution')).toContainText('Not tracked');
    await expect(page.getByRole('heading', { name: 'Case status' })).toBeVisible();
    await expect(page.getByText('Not rated')).toBeVisible();
    for (const banned of ['Healthy', 'within SLA', 'demonstration case records', 'simulated Connect queue'])
      await expect(page.getByText(banned)).toHaveCount(0);
    await expect(page.locator('.rail-link', { hasText: 'Cases' }).locator('.count')).toHaveText(String(summary.data.openCases));
    // Every rail item opens its page with a title and no load error.
    const rail = page.getByRole('complementary', { name: 'Operations' });
    for (const [label, url, title] of [
      ['Cases', /\/ops\/cases$/, 'Cases'],
      ['Monitoring', /\/ops\/monitor$/, 'Shipment monitoring'],
      ['Analytics', /\/ops\/analytics$/, 'Analytics'],
      ['Agent workspace', /\/ops\/agent$/, 'Agent workspace'],
      ['Overview', /\/ops$/, 'Overview'],
    ] as const) {
      await rail.getByRole('link', { name: new RegExp(`^${label}`) }).click();
      await expect(page).toHaveURL(url);
      await expect(page.locator('.o-top h1')).toHaveText(title);
      await expect(rail.getByRole('link', { name: new RegExp(`^${label}`) })).toHaveAttribute('aria-current', 'page');
      await expect(page.getByText(/Couldn’t load|Something went wrong/)).toHaveCount(0);
    }
    await expect(rail.getByRole('link', { name: /^Admin/ })).toHaveCount(0);
    // Cases: search, filter, preview, open the case.
    await rail.getByRole('link', { name: /^Cases/ }).click();
    await page.getByLabel('Search').fill('LR-a6761f972d71');
    await expect(page.locator('[data-row="LR-a6761f972d71"]').first()).toBeVisible();
    await expect(page.locator('[data-row="LR-a45e90e6c95e"]')).toHaveCount(0);
    await page.getByLabel('Search').fill('');
    await page.locator('[data-row="LR-a45e90e6c95e"]').first().click();
    await expect(page.getByRole('complementary', { name: 'Case preview' })).toContainText('LR-a45e90e6c95e');
    await page.goto('/ops/cases/LR-a45e90e6c95e');
    await expect(page.getByRole('heading', { name: 'LR-a45e90e6c95e' })).toBeVisible();
    // Monitoring: shipment search narrows the live list.
    await page.goto('/ops/monitor');
    await page.getByRole('textbox', { name: 'Shipment' }).fill('AU938473');
    const table = page.getByRole('region', { name: /shipments?$/ });
    await expect(table.getByRole('heading', { name: '1 shipment' })).toBeVisible();
    await expect(table.getByRole('link', { name: 'AU938473' })).toBeVisible();
    await expect(table.getByRole('link', { name: 'AU938472' })).toHaveCount(0);
    // No carrier feed in the AWS backend: never "Operating normally".
    await expect(table.getByRole('table').getByText('No carrier feed')).toBeVisible();
    await expect(page.getByText('Operating normally')).toHaveCount(0);
    // Analytics: real counts; untracked series are labelled, not plotted as zero.
    await page.goto('/ops/analytics');
    await expect(page.getByText('Not tracked').first()).toBeVisible();
    await expect(page.getByText('All shipments in DynamoDB')).toBeVisible();
    await expect(page.getByText('demo rules')).toHaveCount(0);
    // Leads aren't administrators.
    await page.goto('/ops/admin');
    await expect(alert(page)).toContainText('can’t open admin settings');
    // Customer-view links in the rail.
    await page.goto('/ops');
    await rail.getByRole('link', { name: /Track/ }).click();
    await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
    // Top bar: appearance control (system / light / dark) and the profile menu.
    await page.goto('/ops');
    await page.getByRole('button', { name: 'Dark appearance' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'System appearance' }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);
    await page.getByRole('button', { name: /account menu/ }).click();
    await page.getByText('Account details').click();
    await expect(page.getByText(/Cognito groups: logiresolve-operations-leads/)).toBeVisible();
    await expect(page.getByRole('group', { name: 'Switch role' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login\?reason=signed-out/);
    expect((await stats(page)).apiCalls).toContain('GET /staff/summary');
  });

  test('operations console on a phone: drawer navigation, no sideways scrolling, both themes', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, 'lead@example.test', PW.lead);
    await expect(page).toHaveURL(/\/ops$/);
    const menu = page.getByRole('button', { name: 'Open navigation' });
    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await menu.click();
    await page
      .getByRole('complementary', { name: 'Operations' })
      .getByRole('link', { name: /^Cases/ })
      .click();
    await expect(page).toHaveURL(/\/ops\/cases$/);
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    for (const theme of ['light', 'dark'])
      for (const path of ['/ops', '/ops/cases', '/ops/cases/LR-a45e90e6c95e', '/ops/monitor', '/ops/analytics', '/track/AU938472']) {
        await page.goto(path);
        await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
        await expect(page.locator('.o-main, .c-main').first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(over, `${path} (${theme}) overflows by ${over}px`).toBeLessThanOrEqual(0);
      }
  });

  test('deployment with only the three staff list routes: every staff role still gets tracking, cases and the overview', async ({
    page,
    request,
  }) => {
    await request.post(`${MOCK}/__mock/config`, { data: { pythonStaff: true } });
    // Administrator (all-groups user): staff tracking for AU938472 without GET /staff/shipments/{id}.
    await signIn(page, 'all@example.test', PW.all);
    await chooseRole(page, 'Administrator');
    await expect(page).toHaveURL(/\/ops$/);
    // Overview: the summary uses other field names (summary.totalShipments …) and is still read.
    const stat = (label: string) => page.locator('.metric', { has: page.locator('.eyebrow', { hasText: label }) });
    await expect(stat('Shipments').locator('.v')).toHaveText(/^\d+$/);
    await expect(stat('Shipments')).toContainText('from /staff/summary');
    await expect(page.getByText(/Couldn’t load/)).toHaveCount(0);
    await page.goto('/track/AU938472');
    await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
    await expect(page.getByText('Cases for this shipment')).toBeVisible();
    await expect(page.getByText('LR-a45e90e6c95e').first()).toBeVisible();
    // Case detail without GET /staff/cases/{id}: same record from the case list; audit marked unavailable.
    await page.goto('/ops/cases/LR-a45e90e6c95e');
    await expect(page.getByRole('heading', { name: 'LR-a45e90e6c95e' })).toBeVisible();
    await expect(page.getByText(/Audit history needs the staff case-detail route/)).toBeVisible();
    await expect(page.getByText(/don’t have access|Your Cognito groups don’t allow/)).toHaveCount(0);
    // Support agent on a shipment the user doesn't own: details and cases, events honestly unavailable.
    await page.getByRole('button', { name: /account menu/ }).click();
    await page.getByRole('group', { name: 'Switch role' }).getByRole('button', { name: 'Support Agent' }).click();
    await expect(page.locator('.live-strip')).toContainText('Signed in as Support Agent');
    await page.goto('/track/AU938473');
    await expect(page.getByRole('heading', { name: 'AU938473' })).toBeVisible();
    await page.goto('/ops/agent');
    await expect(page.getByRole('heading', { name: 'Open cases' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Case LR-/ })).toBeVisible();
    await expect(page.getByText('Calls and chats')).toBeVisible();
    await page.getByLabel('Find a shipment').fill('AU938473');
    await page.getByRole('button', { name: 'Open tracking' }).click();
    await expect(page).toHaveURL(/\/track\/AU938473$/);
    // Customers still can't use any staff route.
    const calls = (await stats(page)).apiCalls;
    expect(calls).toEqual(expect.arrayContaining(['GET /staff/shipments/AU938472', 'GET /staff/shipments', 'GET /staff/cases']));
  });

  test('monitoring: consistent in-network counts, case links from /staff/cases, honest alert actions and labels', async ({
    page,
    request,
  }) => {
    await request.post(`${MOCK}/__mock/config`, { data: { pythonStaff: true } });
    await signIn(page, 'lead@example.test', PW.lead);
    await expect(page).toHaveURL(/\/ops$/);
    await page.goto('/ops/monitor');
    const stat = (label: string) => page.locator('.metric', { has: page.locator('.eyebrow', { hasText: new RegExp(`^${label}$`) }) });
    const inNetwork = Number(await stat('In network').locator('.v').innerText());
    // Depot cards count the same "in network" shipments as the summary.
    const depotCounts = await page.locator('.depot .dc2 .num').allInnerTexts();
    expect(depotCounts.map(Number).reduce((a, b) => a + b, 0)).toBe(inNetwork);
    // The list has no case link; it comes from the case records.
    const table = page.getByRole('region', { name: /shipments?$/ });
    const row = table.locator('tr', { has: page.getByRole('link', { name: 'AU938473' }) });
    await expect(row.getByRole('link', { name: 'LR-a6761f972d71' })).toBeVisible();
    await row.getByRole('link', { name: 'LR-a6761f972d71' }).click();
    await expect(page).toHaveURL(/\/ops\/cases\/LR-a6761f972d71$/);
    await page.goBack();
    // Alerts: one with a case links to it and isn't counted as case-less; one without has no fake action.
    const alerts = page
      .getByRole('region', { name: 'Proactive alerts' })
      .or(page.locator('section', { has: page.getByRole('heading', { name: 'Proactive alerts' }) }));
    await expect(alerts.getByRole('link', { name: 'Open LR-a45e90e6c95e' })).toBeVisible();
    const withoutCase = await alerts
      .locator('.al')
      .filter({ hasNotText: /Open LR-/ })
      .count();
    await expect(stat('Alerts without an open case').locator('.v')).toHaveText(String(withoutCase));
    await expect(alerts.getByRole('button', { name: /Open .* case/ })).toHaveCount(0);
    if (withoutCase) await expect(alerts.getByText('Opening a case needs a staff case API')).toBeVisible();
    // Labels: scan checks are app rules; delivery risk, not "SLA risk".
    await expect(page.getByText('SLA risk')).toHaveCount(0);
    await expect(page.getByText(/Scan checks are LogiResolve rules, not contracted SLAs/)).toBeVisible();
    await expect(page.getByText(/scan check is 24h \(an app rule, not a contracted SLA\)/).first()).toBeVisible();
    // Filters: delivery risk "Not assessed", depot, carrier and search.
    await page.getByLabel('Delivery risk').selectOption('UNKNOWN');
    await expect(table.getByRole('link', { name: 'AU938472' })).toBeVisible();
    await page.getByLabel('Delivery risk').selectOption('');
    await page.getByLabel('Carrier status').selectOption('NOT_CONNECTED');
    await expect(table.locator('tbody tr').first()).toBeVisible();
    await page.getByLabel('Carrier status').selectOption('');
    await page.getByRole('textbox', { name: 'Shipment' }).fill('AU938472');
    await expect(table.getByRole('heading', { name: '1 shipment' })).toBeVisible();
    await table.getByRole('link', { name: 'AU938472' }).click();
    await expect(page).toHaveURL(/\/track\/AU938472$/);
  });

  test('a customer can’t read staff tracking or another customer’s shipment, even by direct URL', async ({ page }) => {
    await signIn(page, 'customer@example.test', PW.customer);
    await expect(page).toHaveURL(/localhost:\d+\/$/);
    expect((await page.request.get('/api/v1/shipments/AU938999')).status()).toBe(403);
    expect((await page.request.get('/api/v1/shipments/AU938999/events')).status()).toBe(403);
    expect((await page.request.get('/api/v1/cases/LR-a45e90e6c95e')).status()).toBe(403);
    const calls = (await stats(page)).apiCalls;
    expect(calls.filter((c) => c.startsWith('GET /staff/'))).toEqual([]);
  });

  test('demo endpoints are disabled in live mode', async ({ page }) => {
    const r = await page.request.post('/api/demo', { headers: { 'x-requested-with': 'logiresolve' }, data: { action: 'reset' } });
    expect(r.status()).toBe(404);
  });
});
