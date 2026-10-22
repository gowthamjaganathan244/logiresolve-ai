import { expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

export const BASE = `http://localhost:${process.env.E2E_PORT ?? 3100}`;
export type Role = 'customer' | 'agent' | 'lead' | 'admin';

export async function resetDemo(request: APIRequestContext) {
  const r = await request.post(`${BASE}/api/demo`, { headers: { 'x-requested-with': 'logiresolve' }, data: { action: 'reset' } });
  expect(r.ok()).toBeTruthy();
}
export async function setSim(request: APIRequestContext, mode: string) {
  await request.post(`${BASE}/api/demo`, { headers: { 'x-requested-with': 'logiresolve' }, data: { action: 'sim', mode } });
}
export async function asRole(context: BrowserContext, role: Role) {
  await context.addCookies([{ name: 'lr-role', value: role, url: BASE }]);
}
/** Wait until the page has no skeleton loaders. */
export async function settled(page: Page) {
  await expect(page.locator('.skel')).toHaveCount(0, { timeout: 15_000 });
}
