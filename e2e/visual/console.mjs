import { chromium } from '@playwright/test';
const url = process.argv[2];
const b = await chromium.launch();
const ctx = await b.newContext();
await ctx.addCookies([{ name: 'lr-role', value: process.argv[3] ?? 'admin', url: 'http://localhost:3100' }]);
const p = await ctx.newPage();
p.on('console', (m) => {
  if (['error', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 600));
});
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 600)));
await p.goto(url);
await p.waitForTimeout(2500);
await b.close();
