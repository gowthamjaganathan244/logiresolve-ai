/** Read-only browser check against the real AWS backend. See playwright.aws.config.ts. */
import { expect, test } from '@playwright/test';

const EMAIL = process.env.E2E_CUSTOMER_EMAIL;
const PASSWORD = process.env.E2E_CUSTOMER_PASSWORD;
const alert = (page: import('@playwright/test').Page) => page.locator('[role="alert"]:not(#__next-route-announcer__)');

test.skip(!EMAIL || !PASSWORD, 'Export E2E_CUSTOMER_EMAIL and E2E_CUSTOMER_PASSWORD in your shell to run against AWS.');

test('customer signs in with Cognito, sees AU938472 from AWS, asks the assistant and signs out', async ({ page, context }) => {
  await page.goto('/login?next=%2Ftrack%2FAU938472');
  await page.getByLabel('Email').fill(EMAIL!);
  await page.getByLabel('Password').fill(PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  if (
    await page
      .getByLabel(/code/i)
      .isVisible({ timeout: 5_000 })
      .catch(() => false)
  ) {
    test.skip(!process.env.E2E_CUSTOMER_TOTP, 'This account needs an MFA code: set E2E_CUSTOMER_TOTP.');
    await page.getByLabel(/code/i).fill(process.env.E2E_CUSTOMER_TOTP!);
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
  }
  await expect(page).toHaveURL(/\/track\/AU938472$/);
  await expect(alert(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'AU938472' })).toBeVisible();
  const cases = page.locator('section', { has: page.getByRole('heading', { name: 'Your cases' }) });
  await expect(cases.getByText('LR-a45e90e6c95e')).toBeVisible();
  expect((await context.cookies()).filter((c) => c.name.startsWith('lr_session.')).every((c) => c.httpOnly)).toBe(true);

  await page.getByLabel('Message the shipment assistant').fill('What is my shipment and investigation status?');
  await page.getByRole('button', { name: 'Send' }).click();
  const panel = page.locator('#assistant');
  await expect(panel.locator('.msg-ai .lead')).toBeVisible({ timeout: 45_000 });
  await expect(panel).not.toContainText('<thinking>');
  await expect(panel.getByText('Verified case records')).toBeVisible();
  await page.screenshot({ path: 'test-results/aws-browser/track-AU938472.png', fullPage: true });

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login\?reason=signed-out/);
});
