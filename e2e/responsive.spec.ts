/**
 * Responsive layout in demo mode (the data set that fills every page): no sideways page scrolling at
 * phone, tablet, laptop and desktop widths in both themes; touch-sized targets on touch screens;
 * the operations drawer on phones; dialogs fit the screen.
 */
import { expect, test } from '@playwright/test';
import { asRole, resetDemo, settled } from './helpers';

test.beforeEach(async ({ request }) => resetDemo(request));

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
const WIDTHS = [320, 390, 430, 768, 1024, 1440];

for (const width of WIDTHS)
  test(`${width}px: every page fits the screen in light and dark`, async ({ page, context }) => {
    test.setTimeout(120_000);
    await asRole(context, 'admin');
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      for (const path of PAGES) {
        await page.goto(path);
        await settled(page);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(over, `${path} (${theme}) scrolls sideways by ${over}px`).toBeLessThanOrEqual(0);
        // Body text never collapses below a readable size.
        const tiny = await page.evaluate(
          () =>
            [...document.querySelectorAll<HTMLElement>('main p, main td, main li')].filter(
              (e) => e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 11,
            ).length,
        );
        expect(tiny, `${path}: text smaller than 11px`).toBe(0);
      }
    }
  });

test.describe('touch screens', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('controls are at least 44px tall and the ops drawer works', async ({ page, context }) => {
    await asRole(context, 'lead');
    await page.goto('/ops');
    await settled(page);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.o-top .btn, .o-top .seg button, .card .btn')]
        .filter((e) => e.offsetParent && e.getBoundingClientRect().height < 44)
        .map((e) => e.textContent?.trim() || e.getAttribute('aria-label')),
    );
    expect(small).toEqual([]);
    const menu = page.getByRole('button', { name: 'Open navigation' });
    await menu.tap();
    const rail = page.getByRole('complementary', { name: 'Operations' });
    await expect(rail).toBeInViewport();
    await rail.getByRole('link', { name: /^Monitoring/ }).tap();
    await expect(page).toHaveURL(/\/ops\/monitor$/);
    await expect(rail).not.toBeInViewport();
  });
  test('customer pages and the assistant work at phone width', async ({ page, context }) => {
    await asRole(context, 'customer');
    await page.goto('/track/AU938472');
    await settled(page);
    const input = page.getByRole('textbox', { name: /message|Ask/i }).first();
    await input.scrollIntoViewIfNeeded();
    await expect(input).toBeInViewport();
    const box = (await input.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  });
});

test('appearance: system, light and dark choices persist without a flash', async ({ page, context }) => {
  await asRole(context, 'customer');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);
  const bg = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  expect(await bg()).toBe('rgb(13, 17, 23)');
  await page.getByRole('button', { name: 'Light appearance' }).click();
  await expect.poll(bg).toBe('rgb(244, 246, 248)');
  // The saved choice is applied by the inline bootstrap before the first paint.
  await page.reload({ waitUntil: 'commit' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'System appearance' }).click();
  await page.reload();
  await expect.poll(bg).toBe('rgb(13, 17, 23)');
});
