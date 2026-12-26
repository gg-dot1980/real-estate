// 瀏覽器檢查（Playwright，不在 npm test 裡）：六個分區的每一頁、每個切換，加上全國圖、網址與選單。
// 先跑 npm run dev，再跑 node tests/ui.check.mjs [分區…] [--width 360]。BASE 預設 http://localhost:8787。
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const base = process.env.BASE || 'http://localhost:8787', args = process.argv.slice(2), w = args.indexOf('--width'), width = w >= 0 ? +args.splice(w, 2)[1] : 360;
const all = JSON.parse(readFileSync(new URL('../web/regions.json', import.meta.url), 'utf8')).map(r => r.key), regions = args.length ? args : all;
const PAGES = [...readFileSync(new URL('../web/app/app.js', import.meta.url), 'utf8').match(/^const PAGES = (.*);$/m)[1].matchAll(/\['([a-z]+)', '/g)].map(m => m[1]);
const browser = await chromium.launch(), bad = new Set();
const watch = (page, at) => { page.on('pageerror', e => bad.add(`${at()} 錯誤 ${e.message}`)); page.on('response', r => { if (r.status() > 399) bad.add(`${r.status()} ${r.url()}`); }); };

async function crawl(region) {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); let at = region; watch(page, () => at);
  await page.goto(`${base}/${region}`); await page.waitForSelector('#menu button'); await page.waitForTimeout(2500);
  assert.ok(await page.locator('#zonemap').isVisible(), region + ' 第一次來沒有打開地圖');
  // 沒有台北、新北的分區，除了資料查核頁與說明「沒有像台北市那樣」以外，不該出現它們的名字。
  const foreign = region.includes('taipei') ? /@@/ : /@@|雙北(?!等)|新北市(?!的中位數|）)/;
  const look = async () => {
    const r = await page.evaluate(() => ({ text: document.getElementById('root').innerText, over: document.documentElement.scrollWidth - innerWidth }));
    const odd = r.text.match(/.{0,20}(NaN|undefined|Infinity|\bnull\b|\[object).{0,20}/); if (odd) bad.add(`${at} 數字異常 ${odd[0]}`);
    if (r.over > 1) bad.add(`${at} 左右捲動 ${r.over}px`); if (r.text.includes('資料載入中')) bad.add(`${at} 沒有載入完`);
    const f = at.includes('quality') ? null : r.text.split('\n').find(t => foreign.test(t)); if (f) bad.add(`${at} 用詞 ${f.slice(0, 80)}`);
  };
  const press = async (ids, where, next) => { for (const id of ids) for (let i = 0; i < await page.locator(`#${id} button`).count(); i++) {
    const b = page.locator(`#${id} button`).nth(i); if (!await b.isVisible()) continue;
    at = `${where} ${id}=${(await b.innerText()).trim()}`; await b.click(); await page.waitForTimeout(50); await look(); if (next) await next(at);
  } };
  for (const p of PAGES) {
    at = `${region} ${p}`; await page.evaluate(h => { location.hash = h; }, p); await page.waitForTimeout(500); await look();
    if (p === 'overview') { await press(['city'], at, a => press(['topic'], a, b => press(['what', 'kind'], b, async () => { const d = page.locator('#map path[data-a]').first(); await d.dispatchEvent('click'); await look(); await d.dispatchEvent('click'); }))); continue; }
    for (const s of await page.locator('#page select').all()) if (await s.isVisible() && await s.isEnabled()) { const v = await s.locator('option').evaluateAll(o => o.map(x => x.value)); at = `${region} ${p} 選單 ${v.at(-1)}`; await s.selectOption(v.at(-1)); await page.waitForTimeout(50); await look(); }
    await press(await page.evaluate(() => [...document.querySelectorAll('#page .seg[id]')].filter(e => e.offsetParent).map(e => e.id)), at);
  }
  // 複選行政區：每個縣市各選第一區和最後一區，再加選一整個縣市，再清除。買房和租房共用同一組。
  const tap = async (sel, i = 0) => { const b = page.locator(sel).nth(i); await b.click(); await page.waitForTimeout(80); };
  for (const p of ['buy', 'rent']) {
    at = `${region} ${p} 複選`; await page.evaluate(h => { location.hash = h; }, p); await page.waitForTimeout(300); await tap('#ancity [data-k="+"]'); await page.waitForTimeout(200);
    // 地圖是預設：每個範圍各看一次，點兩區再清除；全選與清除按鍵。
    await tap('#zonehow [data-k=map]'); assert.equal(await page.locator('#zonemap path[data-area]').count(), await page.evaluate(() => new Set([...document.querySelectorAll('#zonemap path[data-area]')].map(x => x.dataset.area)).size));
    for (let i = 0, n = await page.locator('#zoneview button').count(); i < n; i++) {
      await tap('#zoneview button', i); await look(); if (i === n - 1 || width < 500 && n === 5 && !i && region.includes('taipei')) continue; // 全圖和手機上三個縣市並排的「市區」太密，選單一縣市或放大後才有全部名稱
      const lost = await page.evaluate(() => { const box = document.querySelector('#zonemap').getBoundingClientRect(), names = [...document.querySelectorAll('#zonemap text')].map(t => t.textContent); return [...document.querySelectorAll('#zonemap path[data-area]')].filter(e => { const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return x > box.x && x < box.right && y > box.y && y < box.bottom && !names.some(t => e.getAttribute('aria-label').includes(t)); }).map(e => e.dataset.area); });
      if (lost.length) bad.add(`${at} 範圍 ${i} 沒有名稱 ${lost}`);
    }
    // 縮放：放大後範圍變小，縮到底就是整個分區。
    const wide = () => page.locator('#zonemap').evaluate(e => +e.getAttribute('viewBox').split(' ')[2]), full = await wide(); await tap('#zonein'); assert.ok(await wide() < full * .7); await look(); await tap('#zoneout'); assert.ok(Math.abs(await wide() - full) < 1); assert.ok(await page.locator('#zoneout').isDisabled());
    for (const i of [0, -1]) { await page.locator('#zonemap path[data-area]').nth(i).dispatchEvent('click'); await page.waitForTimeout(700); await look(); }
    assert.equal(await page.locator('#zonemap path[aria-pressed=true]').count(), 2); await tap('#zone [data-zone=all]'); await look(); assert.equal(await page.locator('#zonemap path[aria-pressed=false]').count(), 0); await tap('#zone [data-zone=clear]'); await look(); assert.equal(await page.locator('#zonemap path[aria-pressed=true]').count(), 0);
    await tap('#zonehow [data-k=list]');
    const cities = await page.locator('#zone details').count();
    for (let c = 0; c < cities; c++) { const d = page.locator('#zone details').nth(c); if (!await d.evaluate(e => e.open)) await d.locator('summary').click(); for (const i of [0, -1]) { const b = d.locator('[data-area]').nth(i); if (await b.getAttribute('aria-pressed') === 'false') await b.click(); await page.waitForTimeout(80); await look(); } }
    const text = await page.innerText('#page'); if (!text.includes('所選區域')) bad.add(at + ' 沒有換成所選區域');
    if (p === 'rent') { at += ' 房型'; for (let i = 0; i < 6; i++) { await tap('#rhkinds button', i); await look(); } }
    at = `${region} ${p} 全選`; await tap('#zone [data-all]'); await look(); at = `${region} ${p} 只剩一區`; await tap('#zone [data-zone=clear]'); await look(); await tap('#zone details[open] [data-area]'); await look(); await tap('#zone [data-zone=clear]'); await tap('#zonehow [data-k=map]'); await tap('#ancity button');
  }
  await page.close(); console.log('檢查完', region, width);
}
async function addresses() {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); watch(page, () => '網址');
  const now = async () => { await page.waitForTimeout(300); return page.evaluate(() => [location.pathname + location.hash, document.title]); }, ready = () => page.waitForSelector('#menu button');
  await page.goto(base + '/'); await page.waitForSelector('#nm path[data-c]'); assert.deepEqual(await now(), ['/taiwan', '台灣房市觀測站']);
  await page.locator('#nm .z path[data-c=taoyuan]').click(); await page.locator('#say a', { hasText: '北桃' }).click(); await ready(); assert.deepEqual(await now(), ['/taipei-newtaipei-taoyuan', '北桃房市觀測站']);
  await page.locator('#menu button', { hasText: '市場總覽' }).click(); await page.waitForFunction(() => document.getElementById('h1').innerText.startsWith('桃園市')); // 從哪個縣市進來就先看它
  assert.equal((await now())[0], '/taipei-newtaipei-taoyuan#overview');
  await page.reload(); await ready(); assert.equal((await now())[0], '/taipei-newtaipei-taoyuan#overview');
  await page.locator('.home').click(); assert.deepEqual(await now(), ['/taiwan', '台灣房市觀測站']);
  await page.locator('#reg a', { hasText: '台中' }).first().click(); await ready(); assert.equal((await now())[1], '台中房市觀測站');
  await page.goBack(); assert.equal((await now())[1], '台灣房市觀測站'); await page.goForward(); await ready(); assert.equal((await now())[1], '台中房市觀測站');
  await page.locator('#menu button', { hasText: '我想' }).click(); assert.ok(await page.locator('#want').isVisible()); await page.keyboard.press('Escape');
  for (const [old, h1] of [['/#overview', /買賣移轉|成交/], ['/#types', /房型價格/], ['/#analysis', /我想/]]) { // 發布前就有的分享連結
    await page.goto('about:blank'); await page.goto(base + old); await ready(); await page.waitForTimeout(1500); assert.deepEqual(await now(), ['/taipei-newtaipei' + old.slice(1), '雙北房市觀測站']); assert.match(await page.innerText('#h1'), h1);
  }
  await page.close(); console.log('網址檢查完', width);
}
const queue = [addresses, ...regions.map(r => () => crawl(r))]; // 一次三頁
await Promise.all([0, 1, 2].map(async () => { while (queue.length) await queue.shift()(); }));
await browser.close();
if (bad.size) { console.log([...bad].slice(0, 60).join('\n')); process.exit(1); }
console.log('全部通過');
