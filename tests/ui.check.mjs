// Browser smoke test. Needs Playwright and two running servers:
//   node --no-warnings tools/local-server.mjs --seed --port 8787   (server version with D1 data)
//   python3 -m http.server 8788 --directory dist                    (static only: API missing)
// Run: node tests/ui.check.mjs [screenshot dir]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const shots = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const errors = [];
async function page(url, viewport) {
  const p = await browser.newPage({ viewport });
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(url); await p.waitForFunction(() => !/載入|^$/.test(document.querySelector('.stamp').textContent));
  await p.waitForTimeout(300);
  return p;
}
const text = (p, s) => p.$eval(s, e => e.textContent);
// Server version: data from D1.
let p = await page('http://localhost:8787/', { width: 1280, height: 900 });
assert.match(await text(p, '.stamp'), /D1 已驗證/);
assert.match(await text(p, 'main'), /3,800棟/);
assert.match(await text(p, '.muted'), /2026 年 11 月/);
if (shots) await p.screenshot({ path: shots + '/d1-overview.png', fullPage: true });
await p.click('.tabs button:nth-child(2)');
assert.match(await text(p, '.muted'), /2026 年 9 月/);
assert.match(await text(p, 'main'), /130\.17/); assert.match(await text(p, 'main'), /423件/); assert.match(await text(p, 'main'), /另有 10 區減少/);
await p.evaluate(() => { location.hash = 'districts'; });
await p.waitForSelector('#result table');
assert.match(await text(p, 'thead'), /8 月9 月/);
await p.click('.tabs button:nth-child(1)');
await p.fill('input[type=search]', '板橋'); await p.waitForTimeout(100);
assert.equal(await p.$$eval('#result tbody tr', r => r.length), 1);
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export')]);
assert.equal(dl.suggestedFilename(), 'newtaipei-transfers-202611.csv');
await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100);
assert.match(await text(p, 'main'), /加總一致/); assert.match(await text(p, 'main'), /D1 已驗證批次/);
await p.evaluate(() => { location.hash = 'credit'; }); await p.waitForTimeout(100);
assert.match(await text(p, 'main'), /2026 Q2/); assert.match(await text(p, 'main'), /69\.14%/);
// Mobile.
p = await page('http://localhost:8787/#districts', { width: 390, height: 844 });
assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
if (shots) await p.screenshot({ path: shots + '/d1-mobile.png', fullPage: true });
// Static only: API missing, keep bundled snapshot with original periods and say so.
p = await page('http://localhost:8788/', { width: 1280, height: 900 });
assert.match(await text(p, '.stamp'), /資料快照　2026-12-18　·　資料介面受阻/);
assert.match(await text(p, '.muted'), /2026 年 11 月/);
if (shots) await p.screenshot({ path: shots + '/fallback.png' });
await browser.close();
assert.deepEqual(errors, []);
console.log('UI checks passed');
