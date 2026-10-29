/** Dev-server health: no console errors, React warnings or Next.js issues on any page, for every role. */
import { expect, test, type Page } from '@playwright/test';

const MOCK = `http://127.0.0.1:${process.env.E2E_DEV_MOCK_PORT ?? 4699}`;
const USERS = [
  ['customer@example.test', 'Synthetic-Customer-1!', null, ['/', '/track/AU938472', '/support']],
  [
    'lead@example.test',
    'Synthetic-Lead-1!',
    null,
    ['/ops', '/ops/cases', '/ops/cases/LR-a45e90e6c95e', '/ops/monitor', '/ops/analytics', '/ops/agent', '/track/AU938472'],
  ],
  ['all@example.test', 'Synthetic-AllRoles-1!', 'Administrator', ['/ops', '/ops/admin', '/track/AU938473']],
] as const;

function collect(page: Page) {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || (m.type() === 'warning' && /React|Warning:|hydrat/i.test(m.text())))
      problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('response', (r) => r.status() >= 500 && problems.push(`http ${r.status()}: ${new URL(r.url()).pathname}`));
  return problems;
}
/** The Next.js dev overlay badge shows an issue count when there are errors. */
const nextIssues = (page: Page) =>
  page.evaluate(() => {
    const portal = document.querySelector('nextjs-portal');
    const text = portal?.shadowRoot?.textContent ?? '';
    const m = text.match(/(\d+)\s+Issues?/i);
    return m ? Number(m[1]) : 0;
  });

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__mock/reset`);
});

for (const [email, password, role, pages] of USERS)
  test(`no console errors or Next.js issues: ${email}`, async ({ page }) => {
    const problems = collect(page);
    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    if (role)
      await page
        .getByRole('group', { name: 'Your roles' })
        .getByRole('button', { name: new RegExp(`^${role}`) })
        .click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
    for (const path of pages) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(await nextIssues(page), `Next.js issues on ${path}`).toBe(0);
    }
    // 403/404 network responses the app handles on purpose are not console errors.
    expect(problems.filter((p) => !/Failed to load resource: the server responded with a status of (403|404)/.test(p))).toEqual([]);
  });
