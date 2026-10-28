import { expect, test } from '@playwright/test';
import { asRole, resetDemo, setSim, settled } from './helpers';

test.beforeEach(async ({ request }) => resetDemo(request));
test.afterEach(async ({ request }) => setSim(request, 'none'));

test('case lifecycle: assign, note, escalate, resolve, reopen', async ({ page, context }) => {
  await asRole(context, 'lead');
  await page.goto('/ops/cases/C-83911');
  await settled(page);
  await page.getByLabel('Assignee').selectOption('AG-02');
  await page.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('Assigned to Mei Chen');
  await page.getByLabel('Add an internal note').fill('Receiver confirmed unit 14 by SMS.');
  await page.getByRole('button', { name: 'Add note' }).click();
  await expect(page.locator('.notes')).toContainText('Receiver confirmed unit 14 by SMS.');
  await page.getByRole('button', { name: 'Escalate' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Escalate case' }).click();
  await expect(page.locator('.cd-head')).toContainText('Escalated');
  await page.getByRole('button', { name: 'Resolve', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Resolution', { exact: true }).selectOption('ADDRESS_UPDATED');
  await page.getByRole('dialog').getByRole('button', { name: 'Resolve case' }).click();
  await expect(page.locator('.cd-head')).toContainText('Resolved');
  await page.getByRole('button', { name: 'Reopen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reopen case' }).click();
  await expect(page.getByRole('dialog')).toContainText('Give a reason for reopening.');
  await page.getByRole('dialog').getByLabel('Why are you reopening it?').fill('Receiver says the unit is wrong');
  await page.getByRole('dialog').getByRole('button', { name: 'Reopen case' }).click();
  await expect(page.locator('.cd-head')).toContainText('Reopened');
  await expect(page.locator('.audit')).toContainText('Reopened. Reason: Receiver says the unit is wrong');
});

test('agent requests lead approval; lead approves the high-risk claim', async ({ page, context }) => {
  await asRole(context, 'agent');
  await page.goto('/ops/cases/C-83884');
  await settled(page);
  await expect(page.getByText('Support Agents can’t approve high-risk actions.')).toBeVisible();
  await page.getByRole('button', { name: 'Request lead approval' }).click();
  await expect(page.getByText('Waiting for an Operations Lead')).toBeVisible();
  await context.clearCookies();
  await asRole(context, 'lead');
  await page.reload();
  await settled(page);
  await page.getByRole('button', { name: 'Approve action' }).click();
  await expect(page.locator('.notice.ok')).toContainText('Lodge damage claim for claims review: completed');
  await expect(page.locator('.audit')).toContainText(/Claim CLM-\d+ lodged for review/);
});

test('evidence upload is authorised, recorded and scanned (simulated)', async ({ page, context }) => {
  await asRole(context, 'agent');
  await page.goto('/ops/cases/C-83918');
  await settled(page);
  await page.locator('#att-in').setInputFiles({ name: 'dent-photo.png', mimeType: 'image/png', buffer: Buffer.from('png') });
  await expect(page.locator('.atts')).toContainText('dent-photo.png');
  await expect(page.locator('.scan').first()).toHaveText(/Scanning|Clean/);
  await page.locator('#att-in').setInputFiles({ name: 'notes.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('x') });
  await expect(page.locator('#att-err')).toContainText('Only JPEG');
});

test('case queue filters, search and preview', async ({ page, context }) => {
  await asRole(context, 'lead');
  await page.goto('/ops/cases');
  await settled(page);
  await page.getByLabel('Priority').selectOption('P1');
  await expect(page.locator('tbody tr').first()).toContainText('P1');
  await page.getByLabel('Search').fill('Liam');
  await expect(page.locator('tr[data-row="C-83890"]')).toBeVisible();
  await page.locator('tr[data-row="C-83890"]').click();
  await expect(page.locator('#case-preview')).toContainText('C-83890');
  await page
    .locator('#case-preview')
    .getByRole('link', { name: /Open case/ })
    .click();
  await expect(page).toHaveURL(/\/ops\/cases\/C-83890$/);
});

test('monitoring filters and opens a case from a proactive alert', async ({ page, context }) => {
  await asRole(context, 'lead');
  await page.goto('/ops/monitor');
  await settled(page);
  await page.getByRole('button', { name: /Perth Kewdale/ }).click();
  await expect(page.locator('tbody tr').first()).toContainText('Perth Kewdale');
  await page.getByRole('button', { name: /Perth Kewdale/ }).click();
  const alert = page.locator('li.al', { hasText: 'AU939021' });
  await alert.getByRole('button', { name: /Open delayed shipment case/ }).click();
  await expect(alert).toContainText(/Case C-\d+ opened/);
  await expect(alert.getByRole('link', { name: /Open C-\d+/ })).toBeVisible();
});

test('agent workspace: accept, hold, resume, end, wrap-up; transfer; callback', async ({ page, context }) => {
  await asRole(context, 'agent');
  await page.goto('/ops/agent');
  await settled(page);
  await page.locator('.q-item', { hasText: 'Liam O’Connor' }).click();
  await page.getByRole('button', { name: 'Accept call' }).click();
  await expect(page.locator('#ag-main')).toContainText('Connected to Liam O’Connor');
  await page.getByRole('button', { name: 'Hold' }).click();
  await expect(page.locator('.convo-head')).toContainText('On hold');
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.locator('.convo-head')).toContainText('Connected');
  await page.getByRole('button', { name: 'End call' }).click();
  await expect(page.getByText('After-call work').first()).toBeVisible();
  await page.getByLabel('Disposition').selectOption('Case updated');
  await page.getByRole('button', { name: 'Complete wrap-up' }).click();
  await expect(page.locator('.toast')).toContainText('Wrap-up saved');
  await expect(page.locator('.q-item', { hasText: 'Liam O’Connor' })).toHaveCount(0);
  await expect(page.locator('section', { hasText: 'Recently handled' })).toContainText('CT-7792');

  await page.locator('.q-item', { hasText: 'Sophie Nguyen' }).click();
  await page.getByRole('button', { name: 'Accept chat' }).click();
  await page.getByLabel('Reply to customer').fill('Hi Sophie, I can see your claim.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.utt.agent').last()).toContainText('Hi Sophie');
  await page.getByRole('button', { name: 'Transfer' }).click();
  await page.getByRole('dialog').getByRole('radio', { name: 'Claims team' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Request transfer' }).click();
  await expect(page.locator('.notice.ok')).toContainText('Transfer of CT-7784 to Claims team recorded in demo mode');
  // Wait for the queue to refetch without the transferred chat before selecting the next contact.
  await expect(page.locator('.q-item', { hasText: 'Sophie Nguyen' })).toHaveCount(0);

  await page.locator('.q-item', { hasText: 'Ruby Walsh' }).click();
  await page.getByRole('button', { name: 'Accept call' }).click();
  await page.getByRole('button', { name: 'Callback' }).click();
  await page.getByRole('dialog').getByRole('radio', { name: 'Tomorrow at 9am' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Arrange callback' }).click();
  await expect(page.locator('#ag-main')).toContainText('Callback arranged for 19 Oct, 09:00');
});

test('agent status: offline agents cannot accept contacts', async ({ page, context }) => {
  await asRole(context, 'agent');
  await page.goto('/ops/agent');
  await settled(page);
  await page.getByLabel('Your status').selectOption('Offline');
  await expect(page.getByText('You’re offline.')).toBeVisible();
  await page.locator('.q-item', { hasText: 'Priya Raman' }).click();
  await page.getByRole('button', { name: 'Accept call' }).click();
  await expect(page.locator('#ag-main .notice.bad')).toContainText('Set your status to Available');
});

test('analytics filters recalculate from the same records', async ({ page, context }) => {
  await asRole(context, 'lead');
  await page.goto('/ops/analytics');
  await settled(page);
  const all = await page.locator('.metric .v').first().textContent();
  await page.getByLabel('Exception type').selectOption('MISSING');
  await expect(page.locator('.metric .v').first()).not.toHaveText(all ?? '');
});

test('API failures and timeouts show error states and never claim success', async ({ page, context, request }) => {
  await asRole(context, 'lead');
  await setSim(request, 'error');
  await page.goto('/ops');
  await expect(page.getByText('Couldn’t load operations data')).toBeVisible();
  await setSim(request, 'actions-timeout');
  await page.goto('/ops/cases/C-83911');
  await settled(page);
  await page.getByRole('button', { name: 'Approve action' }).click();
  await expect(page.locator('.notice.warn')).toContainText('The result is unknown');
  await expect(page.locator('.sec.action')).toContainText('Timed out');
});
