import { expect, test } from '@playwright/test';
import { asRole, resetDemo, settled } from './helpers';

test.beforeEach(async ({ request, context }) => {
  await resetDemo(request);
  await asRole(context, 'admin');
});

const ROUTES: [string, RegExp][] = [
  ['/', /Where is your/],
  ['/track/AU938472', /AU938472/],
  ['/support', /What do you need help with/],
  ['/ops', /Overview/],
  ['/ops/agent', /Agent workspace/],
  ['/ops/monitor', /Shipment monitoring/],
  ['/ops/cases', /Cases/],
  ['/ops/cases/C-83884', /Case/],
  ['/ops/analytics', /Analytics/],
  ['/ops/admin', /Admin/],
];

for (const [path, heading] of ROUTES) {
  test(`renders ${path} without console errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toContainText(heading);
    await settled(page);
    expect(errors).toEqual([]);
  });
}

test('unknown pages show not found', async ({ page }) => {
  const res = await page.goto('/does-not-exist');
  expect(res?.status()).toBe(404);
  await expect(page.getByText('Page not found')).toBeVisible();
});

test('unknown tracking numbers and cases show not-found states', async ({ page }) => {
  await page.goto('/track/AU999999');
  await expect(page.getByText('We couldn’t find AU999999')).toBeVisible();
  await page.goto('/ops/cases/C-83921');
  await expect(page.getByText('C-83921 hasn’t been created yet')).toBeVisible();
});

test('deep links survive refresh and browser history works', async ({ page }) => {
  await page.goto('/ops/cases');
  await settled(page);
  await page.getByRole('link', { name: 'Monitoring' }).click();
  await expect(page).toHaveURL(/\/ops\/monitor$/);
  await page.getByRole('link', { name: 'Analytics' }).click();
  await expect(page).toHaveURL(/\/ops\/analytics$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/ops\/monitor$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/ops\/cases$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/ops\/monitor$/);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Shipment monitoring');
});

test('prototype hash links redirect to real routes', async ({ page }) => {
  await page.goto('/#ops.cases.C-83884');
  await expect(page).toHaveURL(/\/ops\/cases\/C-83884$/);
  await page.goto('/#track.AU938702');
  await expect(page).toHaveURL(/\/track\/AU938702$/);
});
