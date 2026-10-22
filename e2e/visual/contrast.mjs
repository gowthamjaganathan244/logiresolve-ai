import AxeBuilder from '@axe-core/playwright';
import { chromium } from '@playwright/test';
const [url, theme] = [process.argv[2], process.argv[3] ?? 'light'];
const b = await chromium.launch();
const ctx = await b.newContext({ colorScheme: theme, reducedMotion: 'reduce' });
await ctx.addCookies([{ name: 'lr-role', value: 'admin', url: 'http://localhost:3100' }]);
const p = await ctx.newPage();
await p.goto(url);
await p.waitForTimeout(2500);
const r = await new AxeBuilder({ page: p }).withRules(['color-contrast']).analyze();
for (const v of r.violations)
  for (const n of v.nodes) console.log(n.html.slice(0, 200), '\n ', n.failureSummary?.replace(/\n/g, ' ').slice(0, 300));
await b.close();
