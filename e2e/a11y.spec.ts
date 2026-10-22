import AxeBuilder from '@axe-core/playwright';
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
for (const theme of ['light', 'dark'] as const) {
  for (const path of PAGES) {
    test(`a11y ${theme} ${path}: no serious or critical violations`, async ({ page, context }) => {
      await asRole(context, 'admin');
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto(path);
      await settled(page);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(
        serious.map(
          (v) =>
            `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes
              .slice(0, 3)
              .map((n) => n.target.join(' '))
              .join(' | ')}`,
        ),
      ).toEqual([]);
    });
  }
}
