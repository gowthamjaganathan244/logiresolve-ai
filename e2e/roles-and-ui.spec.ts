import { expect, test } from '@playwright/test';
import { asRole, resetDemo, settled } from './helpers';

test.beforeEach(async ({ request }) => resetDemo(request));

test('customers cannot open the operations console (server-side)', async ({ page, context }) => {
  await asRole(context, 'customer');
  await page.goto('/ops/cases');
  await expect(page.getByText('This area is for LogiResolve staff.')).toBeVisible();
  await expect(page.locator('.rail')).toHaveCount(0);
  const api = await page.request.get('/api/v1/cases');
  expect(api.status()).toBe(403);
});

test('agents see a restricted state for analytics and admin', async ({ page, context }) => {
  await asRole(context, 'agent');
  await page.goto('/ops/analytics');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Restricted');
  await expect(page.getByText('Support Agents can’t view analytics.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0);
});

test('demo menu switches role and re-checks access on the server', async ({ page, context }) => {
  await asRole(context, 'agent');
  await page.goto('/ops/admin');
  await expect(page.getByText('You don’t have access')).toBeVisible();
  await page.getByRole('button', { name: /Demo · Support Agent/ }).click();
  await page.getByRole('dialog', { name: 'Demo controls' }).getByRole('button', { name: /Admin/ }).click();
  await expect(page.getByRole('heading', { name: 'AWS integrations' })).toBeVisible();
  await expect(page.locator('.pill', { hasText: 'Connected' })).toHaveCount(0);
});

test('theme switch persists across reloads', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Dark appearance' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Light appearance' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('mobile navigation drawer opens and closes', async ({ page, context }) => {
  await asRole(context, 'lead');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/ops');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.locator('#rail')).toHaveClass(/open/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#rail')).not.toHaveClass(/open/);
});

test('keyboard: skip link and case row activation', async ({ page, context }) => {
  await asRole(context, 'lead');
  await page.goto('/ops/cases');
  await settled(page);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  const row = page.locator('tr[data-row="C-83884"]');
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/ops\/cases\/C-83884$/);
});

const VIEWPORTS = [390, 768, 1024, 1440];
const PAGES = [
  '/',
  '/track/AU938472',
  '/support',
  '/ops',
  '/ops/agent',
  '/ops/monitor',
  '/ops/cases',
  '/ops/cases/C-83884',
  '/ops/analytics',
  '/ops/admin',
];
for (const width of VIEWPORTS) {
  for (const theme of ['light', 'dark'] as const) {
    test(`responsive ${width}px ${theme}: no horizontal page scroll`, async ({ page, context }, info) => {
      test.setTimeout(120_000);
      await asRole(context, 'admin');
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      for (const path of PAGES) {
        await page.goto(path);
        await settled(page);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(1);
        if (width === 390 || width === 1440)
          await page.screenshot({ path: info.outputPath(`${path.replace(/\//g, '_') || 'home'}-${width}-${theme}.png`) });
      }
    });
  }
}
