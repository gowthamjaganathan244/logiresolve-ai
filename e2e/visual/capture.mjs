// Captures matching screens from the original prototype (file://, hash routes) and the migrated app.
// Usage: node e2e/visual/capture.mjs <outDir> [width] [theme]
import { chromium } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const out = process.argv[2] ?? 'test-results/visual';
const width = Number(process.argv[3] ?? 1440);
const theme = process.argv[4] ?? 'light';
const base = process.env.APP_URL ?? 'http://localhost:3100';
const original = 'file://' + path.resolve('reference/original.html');
fs.mkdirSync(out, { recursive: true });
const SCREENS = [
  ['home', '', '/'],
  ['track', '#track.AU938472', '/track/AU938472'],
  ['support', '#support', '/support'],
  ['ops', '#ops', '/ops'],
  ['agent', '#ops.agent', '/ops/agent'],
  ['monitor', '#ops.monitor', '/ops/monitor'],
  ['cases', '#ops.cases', '/ops/cases'],
  ['case', '#ops.cases.C-83884', '/ops/cases/C-83884'],
  ['analytics', '#ops.analytics', '/ops/analytics'],
  ['admin', '#ops.admin', '/ops/admin'],
];
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width, height: 1000 },
  timezoneId: 'Australia/Sydney',
  locale: 'en-AU',
  reducedMotion: 'reduce',
  colorScheme: theme,
});
await ctx.addCookies([{ name: 'lr-role', value: 'admin', url: base }]);
await ctx.addInitScript((t) => {
  try {
    localStorage.setItem('lr-role', 'admin');
    localStorage.setItem('lr-theme', t);
  } catch {}
}, theme);
const page = await ctx.newPage();
for (const [name, hash, route] of SCREENS) {
  await page.goto(original + hash);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/${name}-original-${width}-${theme}.png`, fullPage: false });
  await page.goto(base + route);
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `${out}/${name}-next-${width}-${theme}.png`, fullPage: false });
}
await browser.close();
console.log('done', out);
