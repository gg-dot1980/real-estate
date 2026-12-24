// Browser smoke test. Needs Playwright and two running servers:
//   node --no-warnings tools/local-server.mjs --seed --port 8787   (server version with D1 data)
//   python3 -m http.server 8788 --directory dist                    (static only: API missing)
// Run: node tests/ui.check.mjs [screenshot dir]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
// Every page the menu offers: opens each category in turn and reads its second row, then goes back.
const menu = p => p.evaluate(async () => {
  const back = location.hash, out = [], wait = () => new Promise(r => setTimeout(r, 30)), note = () => { const t = PAGES.find(x => x[0] === current())[1]; if (!out.includes(t)) out.push(t); };
  for (const name of [...document.querySelectorAll('#menu button:not([aria-haspopup])')].map(b => b.textContent)) {
    [...document.querySelectorAll('#menu button')].find(b => b.textContent === name).click(); await wait(); note();
    for (const tab of document.querySelector('#sub').hidden ? [] : [...document.querySelectorAll('#sub button')].map(b => b.textContent)) {
      [...document.querySelectorAll('#sub button')].find(b => b.textContent === tab).click(); await wait(); note();
      if (!document.querySelector('#twinbar').hidden) { document.querySelector('#twin [aria-pressed="false"]').click(); await wait(); note(); }
    }
  }
  location.hash = back; await wait(); return out;
});
// Goes to another page of the site the way a link does, keeping what was set so far.
const visit = async (p, h) => { await p.evaluate(h => { location.hash = h; }, h); await p.waitForFunction(h => shown === h && !document.querySelector('.load'), h); };
const fits = async p => assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
const shot = (p, n) => shots && p.screenshot({ path: `${shots}/${n}.png`, fullPage: true });
const S = 'http://localhost:8787/';
// Server version: data from D1 (seeded batches: two months, so no year-on-year yet).
let p = await page(S + '#overview', { width: 1280, height: 900 });
assert.match(await text(p, '.stamp'), /D1 已驗證/); assert.match(await text(p, '.brand'), /頁面更新 \d{4}\/\d\d\/\d\d　資料日期 \d{4}\/\d\d\/\d\d/);
assert.match(await text(p, '#h1'), /新北市 2026 年 11 月買賣移轉 3,800 棟/);
assert.match(await text(p, '#side'), /比上月−12\.6%/);
await p.click('#prev'); assert.match(await text(p, '#h1'), /10 月買賣移轉 4,347 棟/); await p.click('#next');
await p.click('#map [data-a="板橋區"]'); assert.match(await text(p, '#h1'), /板橋區 2026 年 11 月買賣移轉 636 棟/);
await p.click('#back');
await p.fill('#find', '板橋'); assert.equal(await p.$$eval('#heat .r[data-a]', r => r.length), 1);
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export')]);
assert.equal(dl.suggestedFilename(), 'newtaipei-transfers-202610-202611.csv');
assert.match(readFileSync(await dl.path(), 'utf8'), /板橋區,430,636/);
await p.fill('#find', '');
await p.click('#city [data-k="1"]');
assert.match(await text(p, '#h1'), /台北市 2026 年 9 月交易 423 件/); assert.match(await text(p, '#tpx'), /130\.17/);
assert.equal(await p.$('#what [data-k="ann"]'), null);
assert.deepEqual(await p.$$eval('#pick > .seg:not([hidden])', l => l.map(e => e.id)), ['city', 'what']); // city sits with the other switches
await p.click('#mode [data-k="qty"]'); assert.match(await text(p, '#key'), /不到 20/); await p.click('#mode [data-k="yoy"]');
await p.click('#what [data-k="amt"]'); assert.match(await text(p, '#h1'), /140\.13 億元/);
await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100);
assert.match(await text(p, '#page'), /加總一致/); assert.match(await text(p, '#page'), /D1 已驗證批次/); assert.match(await text(p, '#page'), /期別與缺漏/);
await p.evaluate(() => { location.hash = 'credit'; }); await p.waitForTimeout(100);
assert.match(await text(p, '#page'), /2026 Q2/); assert.match(await text(p, '#page'), /69\.14%/);
// Five-year series with a missing month and an annual Taipei metric (synthetic values, API response replaced).
const months = Array.from({ length: 60 }, (_, i) => `${2021 + Math.floor((i + 11) / 12)}-${String((i + 11) % 12 + 1).padStart(2, '0')}`);
const long = async route => {
  const body = await (await route.fetch()).json(), nt = body.series.building_transfers;
  nt.periods = months; for (const a in nt.values) nt.values[a] = months.map((m, i) => m === '2024-12' ? null : i === 59 ? 90 : 100);
  body.series.taipei_building_transfers = { unit: '棟', periods: ['2023', '2024'], values: Object.fromEntries(['中正區', '大同區', '中山區', '松山區', '大安區', '萬華區', '信義區', '士林區', '北投區', '內湖區', '南港區', '文山區'].map(a => [a, [2000, 2500]])) };
  await route.fulfill({ json: body });
};
// Home prices (synthetic API response): both cities, one district below the 10-deal floor in the last month.
const homeCell = (v, n = 20) => ({ n: months.map(() => n), u: months.map((_, i) => i === 59 ? v * 1.1 : v), un: months.map(() => n), m: months.map(() => v), t: months.map(() => v * 30), tn: months.map(() => n) });
const priceRoute = r => r.fulfill({ json: { complete: true, periods: months, areas: Object.fromEntries(['新北市', '台北市', '板橋區', '大安區', '平溪區'].map(a => [a, { existing: homeCell(50, a === '平溪區' ? 3 : 20), new: homeCell(60), presale: homeCell(70) }])) } });
assert.equal(await p.$eval('#topic', e => e.hidden), true); // no prices imported: no switch
for (const viewport of [{ width: 1280, height: 900 }, { width: 360, height: 800 }]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/prices', priceRoute); await p.goto(S + '#overview'); await p.waitForFunction(() => /D1/.test(document.querySelector('.stamp').textContent)); await p.waitForLoadState('networkidle'); // pages without data leave the menu, which changes its height
  // City and topic sit on one row and stay put when switching, whatever the headline length.
  const spot = () => p.$$eval('#city, #topic', l => l.map(e => Math.round(e.getBoundingClientRect().top)));
  const before = await spot(); assert.equal(before[0], before[1]);
  await p.click('#city [data-k="1"]'); assert.deepEqual(await spot(), before); await p.click('#city [data-k="0"]');
  await p.click('#topic [data-k="price"]');
  assert.deepEqual(await spot(), before);
  assert.match(await text(p, '#h1'), /新北市 2026 年 11 月中古屋單價中位數 55 萬元\/坪，比去年同月高 10\.0%/); await fits(p);
  await p.click('#map [data-a="平溪區"]'); assert.match(await text(p, '#h1'), /成交太少/); assert.match(await text(p, '#why'), /只有 3 件/); assert.match(await text(p, '#side'), /樣本不足/);
  await p.click('#city [data-k="1"]'); await p.click('#kind [data-k="presale"]'); await p.click('#what [data-k="ht"]');
  assert.match(await text(p, '#h1'), /台北市 2026 年 11 月預售屋總價中位數 2,100 萬元/); await fits(p);
  await p.click('#what [data-k="hn"]'); assert.match(await text(p, '#h1'), /成交件數 20 件/);
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /實價登錄房價/); await fits(p);
}
// Long history: five years by default, the rest is fetched once on demand; annual metrics have no switch.
const old = Array.from({ length: 170 }, (_, i) => `${2012 + Math.floor((i + 9) / 12)}-${String((i + 9) % 12 + 1).padStart(2, '0')}`), first = { existing: '2012-10', new: '2020-07', presale: '2021-09' };
const cells = (l, v, from) => { const g = x => l.map(m => m < from ? null : x); return { n: g(20), u: l.map((m, i) => m < from ? null : v + (m === old[0] ? 0 : 5)), un: g(20), m: g(v), t: g(v * 30), tn: g(20) }; };
const history = l => ({ complete: true, range: l === old ? 'all' : 'recent', first, periods: l, areas: Object.fromEntries(['新北市', '台北市', '板橋區'].map(a => [a, { existing: cells(l, 50, first.existing), new: cells(l, 60, first.new), presale: cells(l, 70, first.presale) }])) });
for (const [name, viewport] of [['history-wide', { width: 1280, height: 900 }], ['history-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  let calls = 0, fail = true;
  await p.route('**/api/v1/prices*', r => { if (!/range=all/.test(r.request().url())) return r.fulfill({ json: history(old.slice(-60)) }); calls++; return fail ? r.fulfill({ status: 503, body: '' }) : r.fulfill({ json: history(old) }); });
  await p.goto(S + '#overview'); await p.waitForFunction(() => /D1/.test(document.querySelector('.stamp').textContent));
  await p.click('#topic [data-k="price"]');
  const bars = () => p.$eval('#tl', e => +e.getAttribute('aria-valuemax') + 1);
  assert.equal(await bars(), 60); assert.equal(calls, 0); assert.match(await text(p, '#range'), /近 5 年2012 年起/);
  // The extra download fails: say so, keep the five years, and let the reader try again.
  await p.click('#range [data-k="1"]'); await p.waitForFunction(() => /暫時讀不到/.test(document.querySelector('#tln').textContent)); assert.equal(await bars(), 60);
  fail = false; await p.click('#range [data-k="1"]'); await p.waitForFunction(() => +document.querySelector('#tl').getAttribute('aria-valuemax') === 169);
  assert.equal(calls, 2); await fits(p);
  await p.focus('#tl'); for (let i = 0; i < 12; i++) await p.keyboard.press('ArrowDown');
  assert.match(await text(p, '#h1'), /2014 年 11 月中古屋/); assert.match(await text(p, '#side'), /新成屋無資料/); await shot(p, name);
  await p.click('#kind [data-k="new"]'); assert.match(await text(p, '#range'), /2020 年起/); assert.equal(await bars(), 77);
  await p.click('#kind [data-k="presale"]'); assert.equal(await bars(), 63);
  await p.click('#kind [data-k="existing"]'); await p.click('#range [data-k="0"]'); assert.equal(await bars(), 60); assert.equal(calls, 2); await fits(p);
}
// Supply page (synthetic API response): hidden without data, city level only, gaps kept.
const pm = Array.from({ length: 250 }, (_, i) => `${2006 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`), qs = Array.from({ length: 40 }, (_, i) => `${2016 + Math.floor(i / 4)}Q${i % 4 + 1}`);
const hs = Array.from({ length: 11 }, (_, i) => `${2020 + Math.floor((i + 1) / 2)}H${(i + 1) % 2 + 1}`);
const permitCell = k => ({ build: pm.map((_, i) => k * (300000 + 90000 * Math.sin(i / 14))), use: pm.map((_, i) => i === 200 ? null : k * (260000 + 80000 * Math.sin(i / 14 - 2))) });
const supplyRoute = r => r.fulfill({ json: { complete: true, series: {
  home_permit_floor: { unit: '平方公尺', periods: pm, values: { 台北市: permitCell(.4), 新北市: permitCell(1) }, source_url: 'https://statis.moi.gov.tw/' },
  home_permit_cases: { unit: '件', periods: pm, values: { 台北市: { build: pm.map(() => 15), use: pm.map(() => 12) }, 新北市: { build: pm.map(() => 40), use: pm.map(() => 30) } }, source_url: 'https://statis.moi.gov.tw/' },
  unsold_new_homes: { unit: '宅', periods: qs, values: { 台北市: { all: qs.map((_, i) => i === 30 ? null : 3000 + i * 25) }, 新北市: { all: qs.map((_, i) => i === 39 ? 19233 : 20542) } }, source_url: 'https://www.moi.gov.tw/' },
  low_use_homes: { unit: '宅', periods: hs, values: { 台北市: { low: hs.map((_, i) => i === 3 ? null : 62000 - i * 300), all: hs.map(() => 900000) }, 新北市: { low: hs.map((_, i) => 130000 - i * 1000), all: hs.map(() => 1700000) } }, source_url: 'https://www.moi.gov.tw/' } } } });
assert.equal((await menu(p)).includes('供給量'), false);
// Building age (synthetic): Taipei cannot tell undated buildings apart; a district with many undated ones is marked.
const ageBand = (n, undated) => ({ lt10: [10 * n], y10: [10 * n], y20: [20 * n], y30: [30 * n], y40: [20 * n], y50: [10 * n], ...(undated == null ? {} : { undated: [undated] }) });
const ageRoute = r => r.fulfill({ json: { complete: true, cities: { '新北市': { periods: ['2026-12'], values: { '板橋區': ageBand(3, 100), '林口區': { ...ageBand(1, 0), y30: [0], lt10: [40] } } }, '台北市': { periods: ['2026-12'], values: { '大安區': { ...ageBand(1), y20: [0], y50: [30] } } } } } });
for (const viewport of [{ width: 1280, height: 900 }, { width: 360, height: 800 }]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/ages', ageRoute); await p.goto(S + '#ages'); await p.waitForSelector('#agemap path[data-a]');
  assert.match(await text(p, '#why'), /新北市 52\.5%，台北市 80\.0%/); await fits(p);
  const list = () => p.$$eval('#agelist .r[data-a]', l => l.map(e => e.textContent));
  assert.deepEqual(await list(), ['大安區80.0%100', '板橋區60.0%＊300', '林口區30.0%100']);
  await p.click('#agefrom [data-k="50"]'); assert.match(await text(p, '#page'), /這個門檻的比例會偏高/);
  await p.click('#agecity [data-k="0"]'); assert.equal((await list()).length, 2); assert.equal(await p.$$eval('#agemap path[data-a]', l => l.length), 2);
  const [csv] = await Promise.all([p.waitForEvent('download'), p.click('#agecsv')]); assert.equal(csv.suggestedFilename(), 'building-age-202612.csv');
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /屋齡結構/); await fits(p);
}
for (const [name, viewport] of [['supply-wide', { width: 1280, height: 900 }], ['supply-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/supply', supplyRoute); await p.goto(S + '#supply'); await p.waitForFunction(() => document.querySelector('svg.sup path, svg.sup rect'));
  assert.match(await text(p, '#why'), /2025 年第 4 季底待售新成屋：台北市 3,975 宅，比一年前多 100；新北市 19,233 宅，比一年前少 1,309/);
  assert.equal(await p.$$eval('svg.sup', l => l.length), 6); assert.match(await text(p, '#page'), /沒有行政區數字/); assert.match(await text(p, '#page'), /低度使用住宅[\s\S]*6\.6%[\s\S]*59,000 宅\s+比去年同期 −0\.1 個百分點/); await fits(p); await shot(p, name);
  await p.click('#srange [data-k="0"]'); assert.match(await p.$eval('svg.sup[data-t="fl"]', e => e.textContent), /2006/); await fits(p);
  const [d2] = await Promise.all([p.waitForEvent('download'), p.click('#supcsv')]); assert.equal(d2.suggestedFilename(), 'home-permits-200601-202610.csv');
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /住宅供給量[\s\S]*2020 年下半年到2025 年下半年/); await fits(p);
}
// New presale projects (synthetic): Taipei has no homes per district, New Taipei switches from the city report to the case list.
const nq = Array.from({ length: 12 }, (_, i) => `${2023 + Math.floor((i + 3) / 4)}Q${(i + 3) % 4 + 1}`), nc = (periods, values) => ({ unit: '', periods, values: Object.fromEntries(Object.entries(values).map(([a, v]) => [a, { all: periods.map((_, i) => v + i) }])), source_url: 'https://land.gov.taipei/' });
const newRoute = async r => r.fulfill({ json: { complete: true, series: { unsold_new_homes: { unit: '宅', periods: qs, values: { 台北市: { all: qs.map(() => 3000) }, 新北市: { all: qs.map(() => 20000) } }, source_url: 'https://www.moi.gov.tw/' } }, newcases: {
  taipei_presale_cases: nc(nq, { 大安區: 2, 中正區: 4 }), taipei_presale_homes: nc(nq.slice(4), { 台北市: 1500 }), ntpc_presale_cases: nc(nq.slice(0, 7), { 板橋區: 10, 林口區: 20 }), ntpc_presale_homes: nc(nq.slice(0, 7), { 板橋區: 1000, 林口區: 2000 }),
  ntpc_presale_list_cases: nc(nq, { 板橋區: 9, 林口區: 19 }), ntpc_presale_list_homes: nc(nq, { 板橋區: 900, 林口區: 1900 }) } } });
for (const viewport of [{ width: 1280, height: 900 }, { width: 360, height: 800 }]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/supply', newRoute); await p.goto(S + '#supply'); await p.waitForSelector('svg.nc rect[rx]');
  const body = await text(p, '#page'); assert.match(body, /台北市　2026 年第 3 季\s*1,507戶/); assert.match(body, /新北市　2026 年第 3 季\s*2,822戶/); assert.match(body, /只出到 2025 年第 2 季/); assert.match(body, /最近 7 季，清冊的案數少 6%、戶數少 7%/); await fits(p);
  const drawn = c => p.$eval(`svg.nc[data-c="${c}"]`, s => [s.querySelectorAll('rect[rx]').length, s.querySelectorAll('rect[opacity=".45"]').length, s.querySelectorAll('rect[fill="url(#nchatch)"]').length]);
  assert.deepEqual(await drawn('台北市'), [8, 0, 4]); assert.deepEqual(await drawn('新北市'), [12, 5, 0]);
  await p.click('#ncshow [data-k="cases"]'); assert.deepEqual(await drawn('台北市'), [12, 0, 0]); assert.match(await text(p, '#page'), /新北市　2026 年第 3 季\s*50案/); await fits(p);
  const [csv] = await Promise.all([p.waitForEvent('download'), p.click('#nccsv')]); assert.equal(csv.suggestedFilename(), 'presale-new-projects.csv');
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /預售新案　新北市清冊/); await fits(p);
}
// Transfer causes (synthetic API response): hidden without data, one missing month, gifts missing in early years, a district with few sales.
const kinds = { sale: 4000, auction: 40, inherit: 1200, gift: 500, spouse: 300 }, moved = k => Object.fromEntries(Object.entries(kinds).map(([s, v]) => [s, pm.map((_, i) => i === 200 && s === 'inherit' ? null : v * k)]));
const yearOf = (k, early) => Object.fromEntries(Object.entries(kinds).map(([s, v]) => [s, [early && (s === 'gift' || s === 'spouse') ? null : v * k, v * k]]));
const last12 = k => Object.fromEntries(Object.entries(kinds).map(([s, v]) => [s, v * k + 1]));
const moveRoute = r => r.fulfill({ json: { complete: true, periods: pm, cities: { 台北市: moved(.5), 新北市: moved(1) }, source_url: 'https://statis.moi.gov.tw/', districts: {
  新北市: { years: ['2021', '2025'], values: { 板橋區: yearOf(1, true), 平溪區: yearOf(.01, true) }, recent: { from: '2025-12', to: '2026-11', values: { 板橋區: last12(1), 平溪區: last12(.01) } }, source_url: 'https://i.land.ntpc.gov.tw/' },
  台北市: { years: ['2025'], values: { 大安區: yearOf(.5) }, source_url: 'https://land.gov.taipei/' } } } });
assert.equal((await menu(p)).includes('繼承與法拍'), false);
for (const [name, viewport] of [['causes-wide', { width: 1280, height: 900 }], ['causes-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/transfers', moveRoute); await p.goto(S + '#causes'); await p.waitForFunction(() => document.querySelector('svg.sup path'));
  assert.match(await text(p, '#why'), /台北市 30\.0 棟，新北市 30\.0 棟/); assert.match(await text(p, '#page'), /贈與9,600持平20\.0/);
  assert.match(await p.$eval('svg.sup path', e => e.getAttribute('d')), /M.*M/); // the gap breaks the line
  const tight = () => p.$$eval('.scroll', l => l.every(e => e.scrollWidth <= e.clientWidth)); assert.equal(await tight(), true); await fits(p); await shot(p, name);
  await p.click('#mper [data-k="1"]'); await p.click('#mrange [data-k="0"]'); assert.match(await p.$eval('svg.sup', e => e.textContent), /2007/);
  assert.match(await text(p, '#page'), /平溪區401280\.4—/);
  await p.selectOption('#mat', '2021'); assert.match(await text(p, '#page'), /板橋區4,0001,200—4030\.0/); assert.match(await text(p, '#page'), /從 2022 年才有資料/);
  await p.selectOption('#mat', 'recent'); assert.match(await text(p, '#page'), /2025 年 12 月到 2026 年 11 月/); assert.equal(await p.evaluate(() => document.activeElement.id), 'mat');
  const [d4] = await Promise.all([p.waitForEvent('download'), p.click('#movetab')]); assert.equal(d4.suggestedFilename(), 'transfer-causes-newtaipei-last12.csv');
  await p.click('#mcity [data-k="1"]'); assert.match(await text(p, '#page'), /大安區2,00060040020 ?30\.0/); assert.equal(await tight(), true); await fits(p);
  const [d5] = await Promise.all([p.waitForEvent('download'), p.click('#movecsv')]); assert.match(readFileSync(await d5.path(), 'utf8'), /2022-09,2000,20,,250,150,4000,40,,500,300/);
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /繼承、贈與與法拍移轉/); await fits(p);
}
// Land values (synthetic API response): hidden without data, two cities, districts, a year without 公告地價.
const ly = Array.from({ length: 16 }, (_, i) => String(2011 + i)), chg = (v, p) => ({ value: ly.map(() => v), price: ly.map(y => y >= '2016' && y % 2 === 0 ? p : null) }), avg = v => ({ urban: ly.map(() => v) });
const landRoute = r => r.fulfill({ json: { complete: true, series: {
  city_land_change: { unit: '%', periods: ly, values: { 台北市: chg(-.31, 3.9), 新北市: chg(4.76, 10.05) }, source_url: 'https://opdadm.moi.gov.tw/' },
  taipei_land_change: { unit: '%', periods: ly, values: { 台北市: chg(-.31, 3.9), 大安區: chg(-.5, 3) }, source_url: 'https://land.gov.taipei/' },
  ntpc_land_change: { unit: '%', periods: ly, values: { 新北市: chg(4.76, 10.05), 板橋區: chg(10, 8), 平溪區: chg(2, 1) }, source_url: 'https://data.ntpc.gov.tw/' },
  taipei_land_avg: { unit: '元/平方公尺', periods: ly, values: { 台北市: avg(130102), 大安區: avg(500000) }, source_url: 'https://data.taipei/' },
  ntpc_land_avg: { unit: '元/平方公尺', periods: ly, values: { 新北市: avg(18944), 板橋區: avg(193422), 平溪區: avg(1507) }, source_url: 'https://i.land.ntpc.gov.tw/' } } } });
assert.equal((await menu(p)).includes('公告地價'), false);
for (const [name, viewport] of [['land-wide', { width: 1280, height: 900 }], ['land-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/land', landRoute); await p.goto(S + '#land'); await p.waitForFunction(() => document.querySelector('svg.sup rect'));
  assert.match(await text(p, '#why'), /2026 年公告土地現值調幅：台北市 −0\.31%，新北市 \+4\.76%。2026 年公告地價調幅：台北市 \+3\.90%/);
  assert.equal(await p.$$eval('svg[data-g="price"] rect', l => l.length), 12);
  assert.match(await text(p, '#page'), /全市\+4\.76%.*板橋區\+10\.00%\+61\.1%\+8\.00%63\.9平溪區\+2\.00%/); await shot(p, name);
  const tight = () => p.$$eval('.scroll', l => l.every(e => e.scrollWidth <= e.clientWidth)); assert.equal(await tight(), true); await fits(p);
  await p.selectOption('#lyear', '2013'); assert.match(await text(p, '#page'), /2013 年沒有公告新的公告地價/); assert.match(await text(p, '#page'), /板橋區\+10\.00%——63\.9/); assert.equal(await p.evaluate(() => document.activeElement.id), 'lyear');
  await p.click('#lcity [data-k="1"]'); assert.match(await text(p, '#page'), /大安區−0\.50%/); assert.equal(await tight(), true); await fits(p);
  const [d6] = await Promise.all([p.waitForEvent('download'), p.click('#landtab')]); assert.equal(d6.suggestedFilename(), 'land-value-taipei-2013.csv');
  const [d7] = await Promise.all([p.waitForEvent('download'), p.click('#landcsv')]); assert.match(readFileSync(await d7.path(), 'utf8'), /2026,-0\.31,3\.9,4\.76,10\.05/);
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /公告土地現值與公告地價/); await fits(p);
}
// Price index (synthetic API response): hidden without data, two base years, New Taipei published later, quarterly districts.
const im = Array.from({ length: 170 }, (_, i) => `${2012 + Math.floor((i + 7) / 12)}-${String((i + 7) % 12 + 1).padStart(2, '0')}`), iq = Array.from({ length: 56 }, (_, i) => `${2012 + Math.floor((i + 2) / 4)}Q${(i + 2) % 4 + 1}`), nm = im.slice(0, 167);
const level = (P, k) => P.map(p => k * (p < '2018' ? 90 : p < '2019' ? 100 : p < '2026' ? 120 : 126));
const indexRoute = r => r.fulfill({ json: { complete: true, series: {
  taipei: { base: 2018, periods: im, values: Object.fromEntries(['全市', '大樓', '公寓', '小宅'].map(k => [k, level(im, 1)])), source_url: 'https://land.gov.taipei/' },
  taipei_districts: { base: 2018, periods: iq, values: { 台北市: level(iq, 1), 大安區: level(iq, 1), 中山區: iq.map((_, i) => i === 55 ? 90 : 100) }, source_url: 'https://land.gov.taipei/' },
  ntpc: { base: 2025, periods: nm, values: Object.fromEntries(['全市', '大樓', '公寓', '板橋土城', '中和永和', '三重蘆洲', '新莊', '新店', '樹林三峽鶯歌', '汐止', '淡水'].map(k => [k, level(nm, .5)])), source_url: 'https://i.land.ntpc.gov.tw/' },
  ntpc_quarter: { base: 2025, periods: iq, values: Object.fromEntries(['新成屋', '北大特區', '淡海新市鎮', '林口新市鎮', '副都心及頭前重劃區', '板南線(板橋段)', '新店線'].map(k => [k, level(iq, .5)])), source_url: 'https://i.land.ntpc.gov.tw/' } }, costs: costData } });
// Construction cost: Taipei from 2000 with classes from 2003, New Taipei total only and one month behind.
const cm = Array.from({ length: 323 }, (_, i) => `${2000 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`), cost = P => P.map(p => p < '2021' ? 80 : p < '2026' ? 100 : 110), parts = ['總指數', '材料類', '金屬製品類', '勞務類', '工資類'];
const costData = { taipei: { base: 2021, periods: cm, values: Object.fromEntries(parts.map(s => [s, cost(cm).map((v, i) => s !== '總指數' && i < 36 ? null : v)])), source_url: 'https://data.gov.tw/dataset/133203' }, ntpc: { base: 2021, periods: cm.slice(156, -1), values: { 總指數: cost(cm.slice(156, -1)) }, source_url: 'https://data.gov.tw/dataset/125690' },
  national: { base: 2021, periods: cm, values: Object.fromEntries([...parts, '建築工程'].map(s => [s, cost(cm)])), source_url: 'https://data.gov.tw/dataset/8246' } };
assert.equal((await menu(p)).includes('價格指數'), false);
for (const [name, viewport] of [['index-wide', { width: 1280, height: 900 }], ['index-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/index', indexRoute); await p.goto(S + '#index'); await p.waitForFunction(() => document.querySelector('svg.sup path'));
  assert.match(await text(p, '#why'), /台北市 2026 年 9 月比去年同月漲 5\.0%，新北市 2026 年 6 月比去年同月漲 5\.0%/);
  assert.match(await text(p, '#page'), /63\.00點2025 年＝100/); // the official value, not the converted one
  assert.deepEqual(await p.$$eval('#page h2', l => l.map(e => e.textContent)), ['兩市走勢', '各類住宅的價格指數', '分區', '營造成本']); // cost is not a home price, so it comes last
  const ends = await p.$$eval('svg[data-i="both"] path', l => l.map(e => e.getAttribute('d').split(/[ML]/).filter(Boolean).pop().split(' ').map(Number)));
  assert.equal(ends[0][1], ends[1][1]); assert.ok(ends[1][0] < ends[0][0]); // same change on a common base; the later months of New Taipei stay empty
  assert.match(await text(p, '#page'), /大安區126\.00.*中山區90\.00−10\.0%/);
  const [d6] = await Promise.all([p.waitForEvent('download'), p.click('#idxcsv')]), sheet = readFileSync(await d6.path(), 'utf8'); assert.match(sheet, /2026-06,126,126,126,126,63,63,63,126\.00/); assert.match(sheet, /2026-09,126,126,126,126,,,,(\r|$)/);
  assert.match(await text(p, '#page'), /台北市110\.00持平\+10\.0%\+10\.0%/); assert.match(await text(p, '#page'), /台北市到 2026 年 11 月，新北市到 2026 年 10 月，全國到 2026 年 11 月/);
  assert.match(await text(p, '#page'), /台北市2026 年 9 月\+5\.0%\+10\.0%新北市2026 年 6 月\+5\.0%\+10\.0%/); // same months for prices and costs
  assert.equal(await p.$$eval('svg.cost path', l => l.length), 3);
  const [d8] = await Promise.all([p.waitForEvent('download'), p.click('#costcsv')]); assert.equal(d8.suggestedFilename(), 'construction-cost-200001-202611.csv'); assert.match(readFileSync(await d8.path(), 'utf8'), /2000-01,80,,,,,,80,80,80,80,80,80/);
  await fits(p); await shot(p, name);
  for (const [k, re] of [['nz', /樹林三峽鶯歌63\.00/], ['np', /副都心及頭前重劃區63\.00/], ['nm', /板南線\(板橋段\)63\.00/]]) {
    await p.click(`#iview [data-k="${k}"]`); assert.match(await text(p, '#page'), re); await fits(p);
    assert.equal(await p.$$eval('.names td', l => l.every(e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().width <= e.clientWidth - 3; })), true); // names do not run into the numbers
  }
  await p.click('#irange [data-k="0"]'); assert.match(await p.$eval('svg[data-i="both"]', e => e.textContent), /2013/); await fits(p);
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /台北市 12 區每季[\s\S]*台北市營造工程物價指數/); await fits(p);
}
// Renewal, unsafe rebuilds and social homes (synthetic API response): hidden without data, a partial last year, two districts per city with cases.
const geoNames = await p.evaluate(() => geo.map(g => [g.n, g.c ? '台北市' : '新北市'])), of = c => geoNames.filter(g => g[1] === c).map(g => g[0]);
const plans = (c, from, through, segs) => { const years = Array.from({ length: 2027 - from }, (_, i) => String(from + i)); return { years, through, source_url: 'https://uro.gov.taipei/', values: Object.fromEntries(of(c).map(a => [a, Object.fromEntries(Object.entries(segs).map(([s, n]) => [s, years.map(() => a === '大安區' ? n : a === '板橋區' ? n * 2 : 0)]))])) }; };
const homesOf = (names, segs) => ({ period: '2026-12', source_url: 'https://sh.hurc.org.tw/', areas: Object.fromEntries(names.map(a => [a, Object.fromEntries(Object.entries(segs).map(([s, n]) => [s, ['大安區', '板橋區', '台北市', '新北市'].includes(a) ? [n, 1] : [0, 0]]))])) });
const renewData = { complete: true, plans: { renewal: { 台北市: plans('台北市', 2002, '2026-11-30', { approved: 1, building: 1, done: 1 }), 新北市: plans('新北市', 2002, '2026-07-08', { all: 3 }) }, unsafe: { 台北市: plans('台北市', 2017, '2026-11-30', { valid: 20, void: 5 }), 新北市: plans('新北市', 2017, '2026-11-25', { all: 10 }) } },
  social: { taipei: homesOf([...of('台北市'), '台北市'], { done: 1000, building: 200, planned: 0, shared: 5228 }), ntpc: homesOf([...of('新北市'), '新北市'], { done: 400, building: 50, planned: 7 }), central: homesOf(geoNames.map(g => g[0]), { done: 30, building: 60, planned: 0 }) } };
assert.equal((await menu(p)).includes('都更與社宅'), false);
for (const [name, viewport] of [['renewal-wide', { width: 1280, height: 900 }], ['renewal-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/renewal', r => r.fulfill({ json: renewData })); await p.goto(S + '#renewal'); await p.waitForFunction(() => document.querySelector('svg.sup rect'));
  assert.match(await text(p, '#why'), /2021 到 2025 年核定的都市更新案：台北市 15 件，新北市 30 件/); // the partial 2026 is not counted
  assert.match(await text(p, '#page'), /台北市的清冊到 2026 年 11 月 30 日，新北市的清冊到 2026 年 7 月 8 日/); assert.match(await text(p, '#page'), /板橋區30100/);
  assert.match(await text(p, '#page'), /板橋區4301107[\s\S]*不分區400507/);
  assert.equal(await p.$$eval('svg.sup rect[opacity]', l => l.length), 2); await fits(p); await shot(p, name);
  await p.click('#scity [data-k="1"]'); await p.click('#rspan [data-k="0"]'); await p.click('#rkind [data-k="unsafe"]');
  assert.match(await text(p, '#why'), /2017 到 2026 年核定的危老重建案：台北市 250 件，新北市 200 件/); assert.match(await text(p, '#page'), /大安區752525050/); assert.match(await text(p, '#page'), /5,228 戶來自都更/); await fits(p);
  assert.equal(await p.$$eval('.scroll', l => l.every(e => e.scrollWidth <= e.clientWidth)), true);
  const [d6] = await Promise.all([p.waitForEvent('download'), p.click('#renewcsv')]); assert.match(readFileSync(await d6.path(), 'utf8'), /台北市,大安區,危老重建,2026,已失效,5,2026-11-30/);
  const [d7] = await Promise.all([p.waitForEvent('download'), p.click('#socialcsv')]); assert.match(readFileSync(await d7.path(), 'utf8'), /新北市,不分區,市府,規劃中,7,1,2026-12/);
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /都更、危老與社會住宅/); await fits(p);
}
// Home types (synthetic API response): hidden without data, a district below 10 deals, one district's history on request.
const tq = Array.from({ length: 21 }, (_, i) => `${2021 + Math.floor((i + 1) / 4)}Q${(i + 1) % 4 + 1}`), tkeys = ['all', 'lift', 'tower', 'mid', 'walkup', 'house', ...['all', 'lift', 'walkup'].flatMap(t => ['lt15', 's15', 's25', 's35', 's50', 'lt10', 'y10', 'y20', 'y30', 'y40', 'y50'].map(b => t + '-' + b))];
const tcell = (v, n = 50) => Object.fromEntries(tkeys.map(k => [k, { v: [k.startsWith('walkup') ? v / 2 : v, v * .8, v * .5], n: [n, n, n] }])), tline = v => Object.fromEntries(tkeys.map(k => [k, { v: tq.map((_, i) => v + i), n: tq.map(() => 50) }]));
const typeData = { complete: true, periods: tq, at: ['2026Q2', '2025Q2', '2021Q2'], areas: { 台北市: tcell(80), 新北市: tcell(50), 大安區: tcell(100), 板橋區: tcell(60), 平溪區: tcell(9, 3) },
  sales: Object.fromEntries(['台北市', '新北市'].map(c => [c, { tower: [60, 60, 60], mid: [20, 20, 20], walkup: [15, 15, 15], house: [5, 5, 5] }])), series: { 台北市: tline(60), 新北市: tline(30) } };
assert.equal((await menu(p)).includes('房型價格'), false);
for (const [name, viewport] of [['types-wide', { width: 1280, height: 900 }], ['types-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message)); let fail = true;
  await p.route('**/api/v1/types*', r => !/area=/.test(r.request().url()) ? r.fulfill({ json: typeData }) : fail ? r.fulfill({ status: 503, body: '' }) : r.fulfill({ json: { complete: true, periods: tq, series: { 大安區: tline(90) } } }));
  await p.goto(S + '#types'); await p.waitForSelector('#tymap path[data-a]');
  assert.match(await text(p, '#why'), /2025 年 7 月到 2026 年 6 月的每坪中位數：台北市電梯大樓 80\.0 萬元（比一年前高 25\.0%），公寓 40\.0 萬元（比一年前低 37\.5%）/);
  assert.match(await text(p, '#page'), /公寓40\.0−37\.5%持平15%/); assert.match(await text(p, '#tylist'), /大安區100\.0\+25\.0%\+100\.0%50板橋區60\.0/); assert.match(await text(p, '#tylist'), /不列價格：.*平溪區/); await fits(p); await shot(p, name);
  assert.equal(await p.$$eval('#tyline path', l => l.length), 2);
  // The history of a district fails once, then loads on the next try.
  await p.click('#tylist [data-a="大安區"]'); await p.waitForFunction(() => /暫時讀不到/.test(document.querySelector('#tykey').textContent)); assert.equal(await p.$$eval('#tyline path', l => l.filter(e => e.getAttribute('d')).length), 1);
  fail = false; await p.click('#tyback'); await p.click('#tylist [data-a="大安區"]'); await p.waitForFunction(() => [...document.querySelectorAll('#tyline path')].filter(e => e.getAttribute('d')).length === 2);
  await p.selectOption('#tycond', 's25'); assert.match(await text(p, '#page'), /各行政區　電梯大樓，25 到 34 坪/); assert.equal(await p.evaluate(() => document.activeElement.id), 'tycond');
  const [d9] = await Promise.all([p.waitForEvent('download'), p.click('#tycsv')]); assert.equal(d9.suggestedFilename(), 'home-price-lift-s25-2026Q2.csv'); assert.match(readFileSync(await d9.path(), 'utf8'), /台北市,大安區,電梯大樓 25 到 34 坪,2025 年 7 月到 2026 年 6 月,100,50,80,50,50,50/);
  await p.click('#tytype [data-k="house"]'); assert.equal(await p.$eval('#tycond', e => e.disabled), true); assert.match(await text(p, '#page'), /透天厝成交太少/);
  await p.click('#tycity [data-k="0"]'); assert.equal(await p.$('#tylist [data-a="大安區"]'), null); assert.equal(await p.$('#tyback'), null); await fits(p);
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /房型、坪數與屋齡/); await fits(p);
}
// Mortgages (synthetic API response): two areas by quarter, a national monthly rate and one gap.
const line = (n, f) => ({ all: Array.from({ length: n }, (_, i) => f(i)) });
const loanRoute = r => r.fulfill({ json: { complete: true, series: {
  new_mortgage_ltv: { unit: '%', periods: qs, values: { 台北市: line(40, i => 66 + i / 10), 新北市: line(40, i => i === 20 ? null : 69 + i / 10) }, source_url: 'https://www.jcic.org.tw/' },
  new_mortgage_rate: { unit: '%', periods: qs, values: { 台北市: line(40, () => 2.1), 新北市: line(40, () => 2.2) }, source_url: 'https://www.jcic.org.tw/' },
  house_loan_rate: { unit: '%', periods: pm, values: { 全國: line(250, i => 2 + i / 1000) }, source_url: 'https://www.cbc.gov.tw/' },
  house_loan_amount: { unit: '百萬元', periods: pm, values: { 全國: line(250, i => i === 249 ? 72789 : 60000) }, source_url: 'https://www.cbc.gov.tw/' },
  house_loan_balance: { unit: '百萬元', periods: pm, values: { 全國: line(250, i => i === 249 ? 12094739 : 11486471) }, source_url: 'https://www.cbc.gov.tw/' },
  construction_loan_balance: { unit: '百萬元', periods: pm, values: { 全國: line(250, i => i === 249 ? 3374780 : 3459868) }, source_url: 'https://www.cbc.gov.tw/' },
  housing_loan_burden: { unit: '%', periods: qs, values: { 台北市: line(40, () => 67.23), 新北市: line(40, () => 56.85), 全國: line(40, () => 43.12) }, source_url: 'https://www.moi.gov.tw/' },
  housing_price_income: { unit: '倍', periods: qs, values: { 台北市: line(40, () => 15.41), 新北市: line(40, () => 13.03), 全國: line(40, () => 9.88) }, source_url: 'https://www.moi.gov.tw/' } } } });
for (const [name, viewport] of [['loan-wide', { width: 1280, height: 900 }], ['loan-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/mortgage', loanRoute); await p.goto(S + '#credit'); await p.waitForFunction(() => document.querySelector('svg.sup path'));
  assert.match(await text(p, '#why'), /房貸負擔率：台北市 67\.23%，新北市 56\.85%/); assert.equal(await p.$$eval('svg.sup', l => l.length), 7);
  assert.match(await text(p, '#page'), /這些是全國數字，不是雙北/); assert.match(await text(p, '#page'), /12\.09 兆元\s*\+5\.3%/); assert.match(await text(p, '#page'), /728 億元\s*\+21\.3%/); assert.match(await text(p, '#why'), /建築貸款 −2\.5%/);
  assert.equal(await p.$$eval('svg[data-m="pir"] path', l => l.length), 3);
  await fits(p); await shot(p, name);
  await p.click('#lrange [data-k="0"]'); assert.match(await p.$eval('svg[data-m="bank"]', e => e.textContent), /2006/); assert.equal((await p.$$eval('svg[data-m="fresh"] path', l => l[1].getAttribute('d').split('M').length - 1)), 2); await fits(p);
  const [d3] = await Promise.all([p.waitForEvent('download'), p.click('#loancsv')]); assert.match(readFileSync(await d3.path(), 'utf8'), /2025Q3,台北市,房價所得比,15\.41,倍/); assert.match(readFileSync(await d3.path(), 'utf8'), /2026-10,全國,建築貸款餘額,3374780,百萬元/);
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /2021 年第 1 季/); await fits(p);
}
// Buyers (synthetic API response): three areas by quarter, hidden without data.
// Mortgages by district (synthetic API response): one district with gaps, one never listed, one with few loans.
const laQs = Array.from({ length: 71 }, (_, i) => `${2009 + Math.floor(i / 4)}Q${i % 4 + 1}`), laArea = (n, loan, ok = () => true) => { const v = g => laQs.map((_, i) => ok(i) ? g(i) : null); return { n: v(() => n), loan: v(i => loan + i * 100), appraisal: v(i => (loan + i * 100) * 1.5), ltv: v(i => 60 + i / 10), ratio: v(() => 101), rate: v(i => 1.5 + i / 100) }; };
const laData = { complete: true, periods: laQs, source_url: 'https://www.jcic.org.tw/', areas: { 台北市: laArea(3000, 9000), 大安區: laArea(300, 13000), 中正區: laArea(100, 12000), 新北市: laArea(9000, 5000), 板橋區: laArea(900, 6000), 三芝區: laArea(15, 2000), 萬里區: laArea(12, 1000, i => i === 20 || i === 30 || i === 31) } };
for (const [name, viewport] of [['district-loans-wide', { width: 1280, height: 900 }], ['district-loans-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/mortgage', loanRoute); await p.route('**/api/v1/loanareas', r => r.fulfill({ json: laData })); await p.goto(S + '#loans'); await p.waitForFunction(() => document.querySelectorAll('svg[data-l] path').length === 7);
  assert.match(await text(p, '#why'), /2026 年第 3 季板橋區新辦房貸平均每筆 1,300 萬元，比十年前多 44\.4%。核貸成數 67\.00%，平均利率 2\.20%/);
  assert.equal(await p.$eval('#laarea', e => e.options.length), 3); assert.match(await text(p, '#page'), /來源沒有列出：.*石碇區/); assert.match(await text(p, '#lalist [data-a="三芝區"]'), /筆數少/); assert.match(await text(p, '#lalist [data-a="萬里區"]'), /—/);
  await fits(p); await shot(p, name);
  await p.click('#lalist [data-a="萬里區"]'); assert.match(await text(p, '#page'), /71 季裡有 68 季不到 10 筆/); assert.equal(await p.$$eval('svg[data-l="n"] circle', l => l.length), 1);
  await p.click('#larange [data-k="5"]'); assert.match(await text(p, 'svg[data-l="n"]'), /這段期間沒有資料/); await fits(p);
  await p.click('#lacity [data-k="1"]'); assert.equal(await p.$eval('#laarea', e => e.value), '大安區'); await p.selectOption('#laarea', '中正區'); await p.click('#laby [data-k="ltv"]'); assert.match(await text(p, '#lalist [data-a="中正區"]'), /67\.00%\+0\.40\+4\.00/);
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#lacsv')]); assert.equal(d.suggestedFilename(), 'district-home-loans-taipei-2009Q1-2026Q3.csv'); assert.match(readFileSync(await d.path(), 'utf8'), /2009Q1,大安區,300,13000,19500,60,101,1\.5/);
  await p.evaluate(() => { location.hash = 'credit'; }); await p.waitForTimeout(100); assert.equal(await p.$$eval('#page a[href="#loans"]', l => l.length), 1);
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /萬里區 68 季/); await fits(p);
}
const loans = (n, shares) => Object.fromEntries(Object.entries(shares).map(([g, s]) => [g, Array.from({ length: 71 }, (_, i) => n * (s + (g === Object.keys(shares)[0] ? i : g === Object.keys(shares).at(-1) ? 70 - i : 0) / 10) / 100)]));
const buyQs = Array.from({ length: 71 }, (_, i) => `${2009 + Math.floor(i / 4)}Q${i % 4 + 1}`), buyers = (...g) => ({ unit: '筆', periods: buyQs, source_url: 'https://member.jcic.org.tw/main_member/MorgageQuery.aspx', values: Object.fromEntries([['台北市', 3000], ['新北市', 9000], ['全國', 40000]].map(([a, n], k) => [a, loans(n, Object.fromEntries(g.map((x, j) => [x, [10 + k, 30, 25, 18, 10 - k][j]])))])) });
const buyData = { complete: true, series: { buyer_age: buyers('a20', 'a30', 'a40', 'a50', 'a60'), buyer_income: buyers('i0', 'i60', 'i100', 'i200', 'i300'), buyer_home_age: buyers('h0', 'h3', 'h12', 'h21', 'h30') } };
assert.equal((await menu(p)).includes('買方輪廓'), false);
for (const [name, viewport] of [['buyers-wide', { width: 1280, height: 900 }], ['buyers-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/buyers', r => r.fulfill({ json: buyData })); await p.goto(S + '#buyers'); await p.waitForFunction(() => document.querySelectorAll('svg.buy path').length === 9);
  assert.match(await text(p, '#why'), /2026 年第 3 季新辦房貸的人，不到 40 歲的比例：台北市 47\.0%，新北市 48\.0%，全國 49\.0%/);
  assert.match(await text(p, '#page'), /台北市47\.0%3,000/); assert.match(await text(p, '#page'), /台北市47\.0%\+0\.4\+2\.0/); await fits(p); await shot(p, name);
  assert.equal(await p.$$eval('.bands td:first-child, .r.buyer.h span', l => l.every(e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().width <= e.clientWidth; })), true); // labels do not run into the numbers
  await p.click('#buyrange [data-k="0"]'); assert.match(await p.$eval('svg.buy', e => e.textContent), /2009/); await fits(p);
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#buycsv')]); assert.equal(d.suggestedFilename(), 'home-loan-buyers-2009Q1-2026Q3.csv'); assert.match(readFileSync(await d.path(), 'utf8'), /2026Q3,台北市,買方年齡,30 到 39 歲,900,30\.00/);
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /新承做房貸的借款人年齡、年收入與房屋屋齡/); await fits(p);
}
// Population and income (synthetic API responses): 41 districts, one without a rate, income years overlapping the price years.
const NT = '板橋區 土城區 中和區 永和區 新莊區 泰山區 五股區 林口區 三重區 蘆洲區 新店區 深坑區 石碇區 坪林區 烏來區 樹林區 三峽區 鶯歌區 汐止區 金山區 萬里區 淡水區 三芝區 石門區 八里區 瑞芳區 平溪區 雙溪區 貢寮區'.split(' '), TP = '中正區 大同區 中山區 松山區 大安區 萬華區 信義區 士林區 北投區 內湖區 南港區 文山區'.split(' ');
const both = [...TP, ...NT], byArea = fn => Object.fromEntries(both.map((a, i) => [a, fn(a, i)])), rates = k => ({ ...byArea((a, i) => a === '平溪區' ? null : [100 * k + i, 5000, +(20 * k + i / 5).toFixed(2)]), 台北市: [3000, 100000, 21.4 * k], 新北市: [6000, 200000, 26.9 * k] });
const folkCity = k => ({ households: months.map((_, i) => 1000 * k + i * 2), young: months.map(() => 300 * k), work: months.map((_, i) => 1500 * k - i), old: months.map((_, i) => 400 * k + i), in: months.map(() => 50), out: months.map(() => 60) });
const folkRoute = r => r.fulfill({ json: { complete: true, source_url: 'https://data.gov.tw/dataset/77132', moves_url: 'https://data.gov.tw/dataset/77144', periods: months, cities: { 台北市: folkCity(1), 新北市: folkCity(2) }, points: ['2025-12', '2026-11'], years: ['2025'], recent: { from: '2025-12', to: '2026-11' },
  districts: byArea((a, i) => ({ households: [1000, 1010], young: [300, 290], work: [1500, 1490], old: [400, 420], net: [5], recent: { in: 100 + i, out: 120 } })), sales: { transfers: { 2024: rates(1.25), 2025: rates(1) }, deals: { from: '2025-09', to: '2026-08', now: rates(.4), before: rates(.5) } } } });
const pay = k => ({ median: [100, 110, 120].map(x => x * 1e4 * k), mean: [120, 130, 140].map(x => x * 1e4 * k) });
const owners = { periods: ['2020', '2021', '2022', '2023', '2024'], source_url: 'https://www.fia.gov.tw/singlehtml/43?cntId=9efe346a459c449d8111084e20386759', values: {
  台北市: { h1: [46748, 46080, 46923, 47907, 49479], h2: [6363, 6182, 6110, 6131, 6127], h3: [1829, 1799, 1770, 1687, 1659], h4: [767, 722, 695, 670, 676], h5: [897, 871, 832, 805, 778] },
  新北市: { h1: [54384, 55691, 59675, 63519, 66194], h2: [10504, 10434, 10415, 10531, 10187], h3: [3533, 3495, 3387, 3385, 3131], h4: [1612, 1569, 1558, 1565, 1401], h5: [1771, 1704, 1684, 1672, 1446] } } };
const houseTax = { cases: { periods: ['2015', '2016', '2017', '2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025'], source_url: 'https://www.fia.gov.tw/singlehtml/43?cntId=0b1cd314ab8a4b779973ade9338d2248', values: { 台北市: { self: [720952, 712635, 692108, 689556, 691680, 690515, 691976, 692942, 691868, 689476, 639417], other: [79178, 86635, 86910, 97431, 94523, 93440, 91629, 91922, 92618, 93698, 151041], exempt: [145769, 149599, 175738, 181492, 189043, 196498, 202240, 205243, 211546, 219739, 228024] }, 新北市: { self: [1259627, 1266776, 1268698, 1289964, 1290910, 1303909, 1317325, 1328053, 1334345, 1349794, 1238017], other: [132415, 137001, 142235, 140995, 138925, 139157, 135284, 132706, 135418, 135880, 274468], exempt: [180417, 180423, 195376, 202223, 223709, 232979, 238703, 256966, 264200, 277452, 300923] } } },
  amount: { periods: ['2015', '2016', '2017', '2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025'], source_url: 'https://www.fia.gov.tw/singlehtml/43?cntId=0b1cd314ab8a4b779973ade9338d2248', values: { 台北市: { self: [3533692, 3594245, 3637936, 3393231, 3417100, 3541433, 3385012, 3518160, 3548207, 3742937, 3759261], other: [1521025, 1889265, 2100356, 1697210, 1752882, 2072895, 2006750, 2256165, 2268550, 2485694, 3736814] }, 新北市: { self: [5190945, 5262596, 5349428, 5582534, 5781869, 5970804, 6166478, 6442706, 6627209, 6835910, 6288249], other: [784429, 941164, 1055170, 1785353, 1419156, 1118011, 1091050, 995350, 1017379, 1503309, 3452589] } } },
  kinds: { cases: { periods: ['2025'], source_url: 'https://www.fia.gov.tw/singlehtml/43?cntId=0b1cd314ab8a4b779973ade9338d2248', values: { 台北市: { sole: [225806], self: [401099], welfare: [12512], rented: [19778], unsold2: [2928], unsold: [507], other: [110448], uncounted: [17380] }, 新北市: { sole: [555043], self: [634076], welfare: [48898], rented: [22957], unsold2: [5888], unsold: [1142], other: [214787], uncounted: [29694] } } },
    amount: { periods: ['2025'], source_url: 'https://www.fia.gov.tw/singlehtml/43?cntId=0b1cd314ab8a4b779973ade9338d2248', values: { 台北市: { sole: [560382], self: [3175693], welfare: [23186], rented: [105363], unsold2: [85852], unsold: [218220], other: [3204469], uncounted: [122910] }, 新北市: { sole: [2193558], self: [3909027], welfare: [185664], rented: [103344], unsold2: [112860], unsold: [116548], other: [2910633], uncounted: [209204] } } } } }; // 財政資訊中心的實際數字
const earnRoute = r => r.fulfill({ json: { complete: true, survey: { periods: ['2023', '2024', '2025'], values: { 台北市: pay(1.2), 新北市: pay(1), 全國: pay(.9) }, source_url: 'https://www.stat.gov.tw/a' }, tax: { periods: ['2023', '2024'], values: byArea((a, i) => ({ median: [500, 550], mean: [900, 950] })), source_url: 'https://data.gov.tw/dataset/103066' }, jobless: { periods: ['2025H1', '2025H2', '2026H1'], values: Object.fromEntries(['台北市', '新北市', '全國'].map(a => [a, { all: [3.4, 3.4, 3.3] }])), source_url: 'https://data.gov.tw/dataset/6640' }, owners, housetax: houseTax,
  price: { years: ['2023', '2024', '2025'], values: { ...byArea(() => [50, 60, 65]), 台北市: [80, 90, 100], 新北市: [40, 50, 60] }, deals: { ...byArea(a => a === '平溪區' ? [3, 3, 3] : [500, 500, 500]), 台北市: [9000, 9000, 9000], 新北市: [9000, 9000, 9000] } } } });
for (const [name, viewport] of [['people-wide', { width: 1280, height: 900 }], ['people-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/people', folkRoute); await p.route('**/api/v1/income', earnRoute); await p.goto(S + '#people'); await p.waitForSelector('#fmap path');
  assert.match(await text(p, '#why'), /2025 年，每千戶買賣移轉：台北市 21\.4 棟，新北市 26\.9 棟/); assert.equal(await p.$$eval('#fmap path[data-a]', l => l.length), 41); assert.match(await p.$eval('#fmap [data-a="平溪區"]', e => e.getAttribute('fill')), /hatch/);
  assert.match(await text(p, '#page'), /和 2023 年相比/); assert.match(await text(p, '#page'), /貢寮區55\.0\+10\.0%\+20\.0%\+10\.0/); assert.match(await text(p, '#page'), /平溪區55\.0\+10\.0%——/); assert.equal(await p.$$eval('#page svg.sup path', l => l.length), 16);
  assert.match(await text(p, '#page'), /非自住占住家件數19\.1%新制，舊制 2024 年度是 12\.0%非自住占住家稅額49\.9%37\.4 億元/); assert.match(await text(p, '#page'), /全國唯一自住1%225,8062,482 元/); assert.match(await text(p, '#page'), /不代表突然多了這麼多/);
  assert.deepEqual(await p.$$eval('svg[data-t="tax"]', l => l.map(s => [s.querySelectorAll('circle').length, s.querySelector('path').getAttribute('d').split('M').length - 1, /新制/.test(s.textContent)])), [[1, 2, true], [1, 2, true]]); // the line stops where the rules change
  if (shots) await (await p.$('svg[data-t="tax"] >> xpath=ancestor::article')).screenshot({ path: `${shots}/housetax-${name}.png` });
  assert.match(await text(p, '#page'), /非自住房屋持有人數/); assert.match(await text(p, '#page'), /全部82,359 人比 2020 年度 \+14\.7%2 戶以上16,165 人比 2020 年度 −7\.2%5 戶以上1,446 人比 2020 年度 −18\.4%/); assert.match(await text(p, '#page'), /不能相加/);
  if (shots) await (await p.$('svg[data-t="own"] >> xpath=ancestor::article')).screenshot({ path: `${shots}/owners-${name}.png` });
  await fits(p); await shot(p, name);
  await p.selectOption('#fyear', '2024'); assert.match(await text(p, '#why'), /2024 年/);
  await p.click('#fwhat [data-k="deals"]'); assert.match(await text(p, '#why'), /2025 年 9 月到 2026 年 8 月，每千戶中古屋成交/); assert.equal(await p.$('#fyear'), null);
  await p.click('#fcity [data-k="台北市"]'); assert.equal(await p.$$eval('#fmap path[data-a]', l => l.length), 12); await p.selectOption('#fsort', 'old'); assert.equal(await p.$eval('#fsort', e => e.value), 'old'); await fits(p);
  for (const [id, re] of [['fcsv', /新北市,板橋區/], ['earncsv', /2025,1440000,1680000,100/], ['owncsv', /2024,台北市,58719,49479,6127,1659,676,778/], ['taxcsv', /2025,新制,新北市,1238017,6288249,274468,3452589,18\.15,300923,555043,2193558/], ['earntab', /台北市,大安區,550,10\.0,20\.0,10\.0/], ['ftrend', /2026-11,/], ['ftab', /台北市,/]]) { const [d] = await Promise.all([p.waitForEvent('download'), p.click('#' + id)]); assert.match(readFileSync(await d.path(), 'utf8'), re); }
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /雙北 41 區戶數與年齡別人口/); assert.match(await text(p, '#page'), /41 區每個申報戶所得/); assert.match(await text(p, '#page'), /兩市非自住房屋持有人數/); assert.match(await text(p, '#page'), /兩市自住與非自住房屋/); await fits(p);
}
// Pages together: the current tab is on screen on a phone, and each city keeps its colour from page to page.
p = await browser.newPage({ viewport: { width: 360, height: 800 } }); p.on('pageerror', e => errors.push(e.message));
for (const [k, r] of [['transfers', moveRoute], ['land', landRoute], ['index', indexRoute], ['people', folkRoute], ['income', earnRoute], ['ages', ageRoute], ['renewal', r => r.fulfill({ json: renewData })]]) await p.route('**/api/v1/' + k, r);
await p.goto(S + '#index'); await p.waitForFunction(() => document.querySelector('svg.sup path')); await p.waitForLoadState('networkidle'); // tabs without data go once their API has answered
assert.equal((await menu(p)).filter(t => t !== '供給量').join(), '市場總覽,價格指數,公告地價,都更與社宅,屋齡,人口與所得,房貸與資金,繼承與法拍,資料查核');
assert.deepEqual(await p.$$eval('#menu button', l => l.map(e => e.textContent)), ['市場總覽', '房價與供給', '買方與資金', '資料']);
const cityKeys = () => p.$$eval('.key span', l => Object.fromEntries(l.filter(e => /^(台北市|新北市)$/.test(e.textContent)).map(e => [e.textContent, getComputedStyle(e.querySelector('i')).backgroundColor])));
const indexKeys = await cityKeys(); assert.equal(Object.keys(indexKeys).length, 2);
for (const h of ['index', 'renewal', 'causes', 'people', 'land', 'ages', 'credit', 'quality', 'overview']) {
  await p.evaluate(h => { location.hash = h; }, h); await p.waitForTimeout(100); await fits(p);
  assert.equal(await p.evaluate(() => [...document.querySelectorAll('nav button')].filter(e => e.offsetParent).every(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.height >= 40; })), true, h);
  const top = ['index', 'renewal', 'land', 'ages'].includes(h) ? '房價與供給' : ['causes', 'people', 'credit'].includes(h) ? '買方與資金' : null;
  assert.equal(await p.isVisible('#sub'), !!top, h); assert.equal(await p.$$eval('nav [aria-current="page"]', l => l.length), 1, h);
  if (top) { assert.equal(await text(p, '#menu [aria-current]'), top); await p.click('#menu [aria-current]'); assert.equal(await p.evaluate(() => location.hash), '#' + h); }
  if (h === 'land') assert.deepEqual(await cityKeys(), indexKeys);
}
// Rents (synthetic API response): quarters; the yield lags the rent by one quarter; one district below the floor.
const quarters = ['2025Q2', '2025Q3', '2025Q4', '2026Q1', '2026Q2', '2026Q3'];
const rentCell = (r, n = 20) => ({ r: quarters.map((_, i) => i > 3 ? r * 1.1 : r), rn: quarters.map(() => n), t: quarters.map(() => 25000), tn: quarters.map(() => n), y: quarters.map((_, i) => i > 4 || n < 10 ? null : i === 4 ? 2.4 : 2.3), yn: quarters.map((_, i) => i > 4 || n < 10 ? null : n), p: quarters.map((_, i) => i > 4 ? null : 50), market: quarters.map(() => n), social: quarters.map(() => 60), sublet: quarters.map(() => 5) });
const rentRoute = r => r.fulfill({ json: { complete: true, periods: quarters, areas: Object.fromEntries(['新北市', '台北市', '板橋區', '大安區', '平溪區'].map(a => [a, rentCell(1000, a === '平溪區' ? 3 : 20)])) } });
for (const viewport of [{ width: 1280, height: 900 }, { width: 360, height: 800 }]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/rents', rentRoute); await p.route('**/api/v1/supply', supplyRoute); await p.goto(S + '#overview'); await p.waitForFunction(() => /D1/.test(document.querySelector('.stamp').textContent));
  await p.click('#topic [data-k="rent"]');
  assert.match(await text(p, '#h1'), /新北市 2026 年第 3 季租金單價中位數 1,100 元\/坪，比去年同季高 10\.0%/); await fits(p);
  await p.click('#map [data-a="平溪區"]'); assert.match(await text(p, '#h1'), /樣本不足/); assert.match(await text(p, '#why'), /租約 3 件/);
  await p.click('#city [data-k="1"]'); await p.click('#what [data-k="ry"]');
  assert.match(await text(p, '#h1'), /台北市 2026 年第 2 季毛投報率 2\.4%，比去年同季高 0\.10 個百分點/); assert.match(await text(p, '#side'), /社會住宅60/); await fits(p);
  await p.click('#mode [data-k="yoy"]'); assert.match(await text(p, '#key'), /個百分點/);
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /實價登錄租金與毛投報率/); await fits(p);
  // The yield on the overview is in percentage points; the supply page must keep its own unit.
  await p.evaluate(() => { location.hash = 'supply'; }); await p.waitForSelector('svg.sup'); assert.match(await text(p, '#page'), /比去年同季 \+2\.6%/);
}
// Four-quarter rents: same page, longer window, changes only with 30 leases on both sides, and the New Taipei estimate from social housing.
const yearCell = (r, n, s = null) => ({ ...rentCell(r, n), s: quarters.map(() => s), sn: quarters.map(() => s && 200) });
const yearRoute = r => r.fulfill({ json: { complete: true, periods: quarters, areas: Object.fromEntries(['新北市', '台北市', '板橋區', '三芝區', '平溪區'].map(a => [a, rentCell(900)])),
  year: { periods: quarters, areas: { 新北市: yearCell(1000, 80), 台北市: yearCell(1500, 80), 板橋區: yearCell(1000, 40, 1050), 三芝區: yearCell(600, 15, 500), 平溪區: yearCell(500, 3) } } } });
for (const [name, viewport] of [['rent4-wide', { width: 1280, height: 900 }], ['rent4-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/rents', yearRoute); await p.goto(S + '#overview'); await p.waitForFunction(() => /D1/.test(document.querySelector('.stamp').textContent));
  await p.click('#topic [data-k="rent"]');
  assert.match(await text(p, '#h1'), /近四季租金單價中位數 1,100 元\/坪，比一年前高 10\.0%/); assert.match(await text(p, '#why'), /1 區可比較/); assert.match(await text(p, '#side'), /近四季的整戶租約 340 件/);
  assert.match(await text(p, '#tpx'), /估算值/); assert.match(await text(p, '#tpx'), /2 區中有 1 區差距在 10% 以內/); assert.equal((await p.$$('#tpx [data-n]')).length, 2); await fits(p); await shot(p, name);
  await p.click('#map [data-a="三芝區"]'); assert.match(await text(p, '#why'), /不列漲跌/); assert.match(await text(p, '#side'), /不到 30 件，不比較/);
  await p.click('#what [data-k="ry"]'); assert.equal(await p.isVisible('#tpx'), false); assert.match(await text(p, '#apart'), /近四季租金單價中位數 × 12 ÷ 同期中古屋/);
  await p.click('#what [data-k="ru"]'); await p.click('#city [data-k="1"]'); assert.equal(await p.isVisible('#tpx'), false); await fits(p);
}
for (const [name, viewport] of [['wide', { width: 1280, height: 900 }], ['phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/series', long); await p.goto(S + '#overview'); await p.waitForFunction(() => /D1/.test(document.querySelector('.stamp').textContent));
  assert.match(await text(p, '#h1'), /2,610 棟，比去年同月少 10\.0%/); assert.match(await text(p, '#why'), /5 個 11 月裡最少/);
  assert.match(await text(p, '#heath'), /五年熱度/); await fits(p);
  await p.focus('#tl'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowRight');
  assert.match(await text(p, '#h1'), /2024 年 12 月沒有資料/); assert.match(await text(p, '#side'), /期間有缺，不計算/);
  await shot(p, name + '-gap');
  await p.click('#city [data-k="1"]'); await p.click('#what [data-k="ann"]');
  assert.match(await text(p, '#h1'), /台北市 2024 年買賣移轉 30,000 棟，比前一年多 25\.0%/); await fits(p);
  for (const h of ['credit', 'quality']) { await p.evaluate(x => { location.hash = x; }, h); await p.waitForTimeout(50); await fits(p); }
}
// Taipei monthly transfers (synthetic): the default for the city since 2003; districts come from the yearbook of the same year, or the latest one.
const mm = Array.from({ length: 286 }, (_, i) => `${2003 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`), twelve = ['中正區', '大同區', '中山區', '松山區', '大安區', '萬華區', '信義區', '士林區', '北投區', '內湖區', '南港區', '文山區'];
const monthRoute = yearly => async r => {
  const body = await (await r.fetch()).json();
  body.series.taipei_monthly_transfers = { unit: '棟', periods: mm, values: { 台北市: mm.map((_, i) => i === 285 ? 2200 : i === 0 ? 5000 : 2000) } };
  if (yearly) body.series.taipei_building_transfers = { unit: '棟', periods: ['2023', '2024', '2025'], values: Object.fromEntries(twelve.map((a, i) => [a, [1000, 2000, i ? 2500 : 1500]])) };
  await r.fulfill({ json: body });
};
for (const [name, viewport] of [['month-wide', { width: 1280, height: 900 }], ['month-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/series', monthRoute(true)); await p.goto(S + '#overview'); await p.waitForFunction(() => /D1/.test(document.querySelector('.stamp').textContent)); await p.waitForLoadState('networkidle');
  await p.click('#city [data-k="1"]');
  assert.match(await text(p, '#h1'), /台北市 2026 年 10 月買賣移轉 2,200 棟，比去年同月多 10\.0%/); assert.match(await text(p, '#why'), /各區是 2025 年全年/);
  assert.match(await text(p, '#side'), /近 12 個月合計24,200 棟合計比前一年\+0\.8%/); assert.match(await text(p, '#maph'), /^2025 年各區全年買賣移轉棟數$/); assert.match(await text(p, '#heat'), /大安區2,500\+25\.0%/);
  assert.match(await text(p, '#range'), /近 5 年2003 年起/); await fits(p); await shot(p, name);
  assert.equal(await p.$$eval('#pick .seg:not([hidden]) button', l => new Set(l.map(e => Math.round(e.getBoundingClientRect().top))).size) <= 2, true);
  await p.hover('#map [data-a="大安區"]'); assert.match(await text(p, '#tip'), /2,500 棟比前一年 \+25\.0%/);
  const [csv] = await Promise.all([p.waitForEvent('download'), p.click('#export')]); assert.equal(csv.suggestedFilename(), 'taipei-transfers-annual-2023-2025.csv');
  await p.click('#zoom'); assert.match(await text(p, '#maph'), /^2025 年/); await p.fill('#find', '大安'); assert.equal(await p.$$eval('#heat .r[data-a]', l => l.length), 1); await p.fill('#find', '');
  // A month in a year that has its own yearbook; picking a district opens that year, and going back returns to the month.
  await p.focus('#tl'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); assert.match(await text(p, '#maph'), /^2024 年/);
  await p.click('#map [data-a="大安區"]'); assert.match(await text(p, '#h1'), /大安區 2024 年買賣移轉 2,000 棟/); assert.equal(await p.getAttribute('#what [data-k="ann"]', 'aria-pressed'), 'true'); await fits(p);
  await p.click('#back'); assert.match(await text(p, '#h1'), /台北市 2024 年 10 月買賣移轉 2,000 棟/);
  await p.click('#map [data-a="大安區"]'); await p.click('#what [data-k="mon"]'); assert.match(await text(p, '#h1'), /台北市 2024 年 10 月/);
  await p.click('#range [data-k="1"]'); assert.equal(await p.$eval('#tl', e => +e.getAttribute('aria-valuemax')), 285); await fits(p);
  await p.click('#what [data-k="tx"]'); assert.match(await text(p, '#h1'), /交易 423 件/); assert.match(await text(p, '#maph'), /^各區交易件數$/); assert.match(await text(p, '#apart'), /兩種統計/);
}
p = await browser.newPage(); p.on('pageerror', e => errors.push(e.message)); // no yearbook: say that only the city is known
await p.route('**/api/v1/series', monthRoute(false)); await p.goto(S + '#overview'); await p.waitForFunction(() => /D1/.test(document.querySelector('.stamp').textContent));
await p.click('#city [data-k="1"]'); assert.match(await text(p, '#h1'), /2,200 棟/); assert.match(await text(p, '#why'), /只有全市數字/); assert.match(await text(p, '#heatn'), /只有全市數字/);
// Taipei presale cancellations (synthetic API response): city only at first, then districts; New Taipei has no such switch.
const cq = ['2024Q3', '2024Q4', '2025Q1', '2025Q2', '2025Q3', '2025Q4', '2026Q1', '2026Q2', '2026Q3'];
const cancelRoute = async r => {
  const body = await (await r.fetch()).json(), d = v => cq.map((_, i) => i < 2 ? null : v);
  body.series.presale_cancellations = { unit: '件', periods: cq, values: { 台北市: [17, 33, 29, 36, 26, 40, 42, 47, 44], 文山區: d(5), 大安區: d(10), 士林區: d(0) } };
  body.series.presale_filings = { unit: '件', periods: cq.slice(4), values: { 台北市: [961, 1090, 1075, 1186, 1026] } };
  body.series.taipei_building_transfers = { unit: '棟', periods: ['2024', '2025'], values: { 台北市: [29930, 23134] } }; // all four switches present
  await r.fulfill({ json: body });
};
for (const [name, viewport] of [['cancel-wide', { width: 1280, height: 900 }], ['cancel-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  await p.route('**/api/v1/series', cancelRoute); await p.goto(S + '#overview'); await p.waitForFunction(() => /D1/.test(document.querySelector('.stamp').textContent));
  assert.equal(await p.$eval('#what', e => e.hidden), true);
  await p.click('#city [data-k="1"]'); await p.click('#what [data-k="can"]');
  assert.match(await text(p, '#h1'), /台北市 2026 年第 3 季預售屋解約 44 件，比去年同季多 69\.2%/); assert.match(await text(p, '#why'), /1,026 件的 4\.3%/);
  assert.match(await text(p, '#side'), /近 4 季合計173 件/); assert.equal(await p.$eval('#mode', e => e.hidden), true); await fits(p); await shot(p, name);
  assert.equal(await p.$$eval('#what button', l => l.length), 4); assert.equal(await p.$$eval('#pick .seg:not([hidden]) button', l => new Set(l.map(e => Math.round(e.getBoundingClientRect().top))).size) <= 2, true);
  assert.match(await text(p, '#key'), /^01 到 23 到 45 到 78 以上/); assert.match(await text(p, '#small'), /增減的件數/); assert.match(await text(p, '#heat'), /大安區100/);
  await p.click('#map [data-a="士林區"]'); assert.match(await text(p, '#h1'), /士林區 2026 年第 3 季預售屋解約 0 件/);
  await p.focus('#tl'); for (let i = 0; i < 8; i++) await p.keyboard.press('ArrowLeft'); assert.match(await text(p, '#h1'), /沒有資料/); assert.match(await text(p, '#why'), /行政區數字從 2025 年第 1 季開始/); await fits(p);
  await p.click('#what [data-k="tx"]'); assert.equal(await p.$eval('#mode', e => e.hidden), false);
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /台北市預售屋解約件數[\s\S]*新北市解約件數　未接入/); await fits(p);
}
// Analysis page (synthetic API responses): loan-to-value moves with sales, everything else is unrelated waves. Hidden without data; only 買房 without a rent index.
const am = Array.from({ length: 213 }, (_, i) => `${2009 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`), aq = Array.from({ length: 71 }, (_, i) => `${2009 + Math.floor(i / 4)}Q${i % 4 + 1}`), twoCities = fn => ({ 台北市: { all: fn(1) }, 新北市: { all: fn(1.1) } });
const drift = (n, step, s) => { const out = []; let v = 0; for (let i = 0; i < n; i++) { s = s * 16807 % 2147483647; v = v * .8 + (s / 2147483647 - .5) * step; out.push(v); } return out; };
const lt = drift(71, 6, 11), hp = drift(71, 6, 5), rt = drift(71, .3, 23), atM = a => am.map((_, i) => a[Math.floor(i / 3)]), nat = fn => ({ unit: '百萬元', periods: am, values: { 全國: { all: am.map((_, i) => fn(i)) } }, source_url: 'https://www.cbc.gov.tw/' }), byQ = (fn, u = '%') => ({ unit: u, periods: aq, values: twoCities(k => aq.map((_, i) => fn(i, k))), source_url: 'https://www.jcic.org.tw/' });
const idx = (base, k) => ({ base, periods: am, values: { 全市: atM(hp).map((v, i) => k * (80 + i / 8 + v)) }, source_url: 'https://land.gov.taipei/' }), idx2 = o => ({ base: 2021, periods: am, values: Object.fromEntries(Object.entries(o).map(([s, g]) => [s, am.map((_, i) => 90 + i * g)])), source_url: 'https://data.gov.tw/dataset/131825' });
const analysisRoutes = rents => ({ index: { complete: true, series: { taipei: idx(2018, 1), ntpc: idx(2025, .8) }, costs: { taipei: idx2({ 總指數: .1 }), ntpc: idx2({ 總指數: .1 }), national: idx2({ 總指數: .1 }) }, ...(rents && { rents: { taipei: idx2({ rent: .08 }), national: idx2({ all: .12, rent: .09 }) } }) },
  mortgage: { complete: true, series: { new_mortgage_ltv: byQ((i, k) => 70 * k + lt[i]), new_mortgage_rate: byQ(i => 2 + rt[i]), housing_loan_burden: byQ(i => 50 + i / 10), house_loan_rate: nat(() => 2), house_loan_amount: nat(i => 50000 + 90 * (i % 40)), house_loan_balance: nat(i => 9e6 + i * 9000), construction_loan_balance: nat(i => 2e6 + i * 5000) } },
  transfers: { complete: true, periods: am, cities: Object.fromEntries(['台北市', '新北市'].map((c, k) => [c, Object.fromEntries(Object.keys(kinds).map(x => [x, atM(lt).map(v => Math.round((k + 1) * 2000 * (1 + v / 20)))]))])), source_url: 'https://statis.moi.gov.tw/', districts: {} },
  supply: { complete: true, series: { home_permit_floor: { unit: '平方公尺', periods: am, values: Object.fromEntries(['台北市', '新北市'].map(c => [c, { build: am.map((_, i) => 200000 + 7919 * (i * i % 23)), use: am.map(() => 150000) }])), source_url: 'https://statis.moi.gov.tw/' } } },
  layouts: { complete: true, ...JSON.parse(readFileSync(new URL('./fixtures/layouts-202608.json', import.meta.url), 'utf8')).doc },
  prices: { complete: true, range: 'recent', first: {}, periods: am.slice(-24), areas: Object.fromEntries([...['台北市', '新北市'].map((c, k) => [c, { presale: { u: am.slice(-24).map((_, i) => i === 20 ? null : 120 - 45 * k) } }]), ...[['大同區', 1], ['中山區', 2], ['大安區', 3], ['信義區', 0]].map(([a, n]) => [a, { existing: { n: am.slice(-24).map((_, i) => i < 12 ? 9 : n) } }])]) },
  rents: { complete: true, periods: aq.slice(-8), areas: Object.fromEntries(['台北市', '新北市'].map(c => [c, Object.fromEntries([['r', 1500], ['rn', 50], ['t', 40000], ['tn', 50], ['y', 2.4], ['yn', 50], ['p', 80], ['market', 50], ['social', 5], ['sublet', 5]].map(([k, v]) => [k, aq.slice(-8).map((_, i) => i === 7 && 'yp'.includes(k[0]) ? null : v)]))])),
    ...(rents === 'pooled' && { kinds: { period: '2026Q3', ...JSON.parse(readFileSync(new URL('./fixtures/rent-kinds-2026q3.json', import.meta.url), 'utf8')).doc }, year: { periods: aq.slice(-4), areas: Object.fromEntries([['台北市', 2.5, 300], ['新北市', 2.5, 300], ['板橋區', 3.2, 60], ['林口區', 1.1, 30], ['三芝區', 5, 12]].map(([a, y, n]) => [a, Object.fromEntries([['r', 1500], ['rn', n], ['t', 40000], ['tn', n], ['y', y], ['yn', n], ['p', 60], ['s', null], ['sn', null]].map(([k, v]) => [k, aq.slice(-4).map((_, i) => i === 3 && 'yp'.includes(k[0]) ? null : v)]))])) } }) } });
assert.equal(await p.$('#menu [aria-haspopup]'), null); assert.equal((await menu(p)).includes('連動與政策'), false);
// Thermometer: one light per city, an item less where a source is missing, and no page without the presale cases.
for (const [name, viewport] of [['thermo-wide', { width: 1280, height: 900 }], ['thermo-phone', { width: 360, height: 800 }]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  const routes = analysisRoutes(true), cq = aq.slice(-20), cases = k => ({ unit: '案', periods: cq, values: { 甲區: { all: cq.map((_, i) => k + i) } }, source_url: 'https://plvr.land.moi.gov.tw/' });
  routes.supply.newcases = { taipei_presale_cases: cases(10), ntpc_presale_list_cases: cases(20) };
  for (const [k, json] of Object.entries(routes)) await p.route('**/api/v1/' + k, r => r.fulfill({ json }));
  await p.goto(S + '#thermo'); await p.waitForSelector('#page svg.sup rect'); assert.equal(await text(p, '#h1'), '市場溫度計'); assert.match(await text(p, '#why'), /台北市 \d{4} 年第 \d 季.*是「(冷|偏冷|普通|偏熱|熱)」，新北市/);
  assert.match(await text(p, '.est strong'), /計算推估，僅供參考/); assert.equal(await p.$$eval('.th', l => l.length), 2); assert.equal(await p.$$eval('.th .ths>div', l => l.length), 6); // no cancellations here
  await p.hover('#page svg.sup'); assert.match(await text(p, '#tip'), /分成交量 \d+房價 \d+/); await fits(p); await shot(p, name);
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#thcsv')]); assert.match(readFileSync(await d.path(), 'utf8'), /城市,季,分數,燈號,成交量分數,房價分數,預售新案分數,預售解約分數\r\n台北市,/);
  await p.click('#sub button:first-child'); assert.equal(await p.evaluate(() => location.hash), '#overview'); await p.click('#sub button:nth-child(2)'); assert.equal(await p.evaluate(() => location.hash), '#thermo');
}
p = await browser.newPage({ viewport: { width: 1280, height: 900 } }); p.on('pageerror', e => errors.push(e.message));
for (const [k, json] of Object.entries(analysisRoutes(true))) await p.route('**/api/v1/' + k, r => r.fulfill({ json }));
await p.goto(S + '#thermo'); await p.waitForSelector('[data-say="buyer"]'); assert.equal(await text(p, '#h1'), '我想買房');
// Before the first import of the layouts, the builder and the list of homes stay away and the rest of the page works.
p = await browser.newPage({ viewport: { width: 360, height: 800 } }); p.on('pageerror', e => errors.push(e.message));
for (const [k, json] of Object.entries({ ...analysisRoutes(true), layouts: { complete: false } })) await p.route('**/api/v1/' + k, r => r.fulfill({ json }));
await p.goto(S + '#build'); await p.waitForSelector('[data-say="buyer"]'); assert.equal(await text(p, '#h1'), '我想買房'); assert.equal(await p.$('.homes'), null); await p.waitForLoadState('networkidle'); await p.click('#menu [aria-haspopup]'); assert.equal((await text(p, '#want')).includes('蓋房'), false); await p.keyboard.press('Escape'); assert.match(await text(p, '[data-say="buyer"]'), /先準備約/); await fits(p);
for (const [name, viewport, rents] of [['analysis-wide', { width: 1280, height: 900 }, true], ['analysis-phone', { width: 360, height: 800 }, 'pooled'], ['analysis-early', { width: 360, height: 800 }, false]]) {
  p = await browser.newPage({ viewport }); p.on('pageerror', e => errors.push(e.message));
  for (const [k, json] of Object.entries(analysisRoutes(rents))) await p.route('**/api/v1/' + k, r => r.fulfill({ json }));
  // Every calculator starts with the notice, has no index row, and keeps its method folded at the end until asked for.
  await p.goto(S + '#analysis'); await p.waitForSelector('[data-say="buyer"]'); assert.equal(await text(p, '#h1'), '我想買房'); // an old link opens the home page
  for (const h of ['buy', 'sell', 'rent', 'let', 'build', ...(rents ? ['cmp'] : []), 'links']) {
    await visit(p, h); assert.match(await p.$eval('#page', e => e.firstElementChild.textContent), /^計算推估，僅供參考/); assert.equal(await p.$('.toc'), null); assert.equal(await p.evaluate(() => /NaN|undefined|Infinity/.test(document.querySelector('#page').innerHTML)), false, h); await fits(p);
    assert.equal(await p.$eval('#anhow', e => e.open), false); await p.click('#anmore'); assert.equal(await p.$eval('#anhow', e => e.open && e.querySelectorAll('p').length > 1), true, h);
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#ancsv')]); assert.match(d.suggestedFilename(), /^housing-[a-z-]+-taipei\.csv$/); assert.ok(readFileSync(await d.path(), 'utf8').split('\r\n').length > 4, h);
  }
  assert.equal(await p.isVisible('#totop'), true); await p.click('#totop'); await p.waitForFunction(() => scrollY === 0 && document.querySelector('#totop').hidden);
  assert.match(await text(p, '#why'), /核貸成數上升時，同一季的成交量多半增加/); assert.match(await text(p, '#andet .per'), /2010–2015\+/); assert.equal(await p.$$eval('.role:not(.start)', l => l.length), 4);
  await p.click('#anlist summary'); await p.click('#anlist details button'); assert.match(await text(p, '#andet h3'), /看不出/); assert.equal(await p.$eval('#anlist details', e => e.open), true); await fits(p);
  if (rents) { await p.click('#ancity [data-k="新北市"]'); assert.match(await p.$eval('#anhow', e => e.textContent), /新北沒有自己的房租指數/); assert.equal(await p.$$eval('#anrent path', l => l.length), 2); await fits(p); await p.click('#ancity [data-k="台北市"]'); } else assert.equal(await p.$('#anrent'), null);
  await visit(p, 'build'); assert.deepEqual(await p.$$eval('[data-part="maker"] .stk', l => l.map(e => e.querySelectorAll('rect').length)), [1, 6, 3]); await visit(p, 'buy');
  // Starting cash comes first, as charts: a slider in steps of 100 updates them, and the amounts with their sources are folded away.
  const dl = '[data-dial="deal"] ', paid = () => p.$$eval('[data-part="buyer"] .pb', l => l.map(e => e.querySelectorAll('i').length)), price = rents === 'pooled' ? '1,800' : '2,400';
  assert.match(await text(p, '[data-say="buyer"]'), new RegExp(`^買 ${price} 萬元的房子，先準備約 [\\d,]+ 萬元，之後每個月約 [\\d.]+ 萬元`)); assert.deepEqual(await paid(), [3, 3, 4, 4]);
  await p.focus(dl + 'input'); await p.keyboard.press('ArrowRight'); const up = v => (+price.replace(',', '') + v).toLocaleString('en-US');
  assert.deepEqual(await p.$$eval(dl + 'output', l => l.map(e => e.textContent)), [up(100) + ' 萬元']); assert.match(await text(p, '[data-say="buyer"]'), new RegExp('^買 ' + up(100)));
  await p.click(dl + '[data-by="1"]'); await visit(p, 'sell'); assert.match(await text(p, '[data-say="seller"]'), new RegExp('^賣 ' + up(200))); await visit(p, 'buy'); assert.equal(await p.$eval(dl + 'input', e => e.getAttribute('aria-valuetext')), up(200) + ' 萬元');
  for (const end of ['End', 'Home']) for (const k of ['deal', 'make']) { await visit(p, k === 'deal' ? 'buy' : 'build'); await p.focus(`[data-dial="${k}"] input`); await p.keyboard.press(end); if (end === 'End') assert.equal(await text(p, `[data-dial="${k}"] output`), k === 'deal' ? '16,000 萬元' : '8,000 萬元'); await fits(p); assert.equal(await p.evaluate(() => /NaN|undefined|Infinity/.test(document.querySelector('#page').innerHTML)), false); }
  await visit(p, 'buy');
  // At the central bank's threshold the loan is capped, so a fourth part shows the extra cash; one step below nothing changes.
  const slide = v => p.$eval(dl + 'input', (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }, v);
  await slide(7900); assert.deepEqual([await paid(), await p.$$eval('.over', l => l.length)], [[3, 3, 4, 4], 0]);
  // Grace period: the cash needed first and both ways to pay stand in one row, even on a phone, and heights compare within the monthly group; the suggested income uses the payment after it ends; none from the threshold on.
  const box = await p.$$eval('.pb > div', l => l.map(e => ({ y: Math.round(e.getBoundingClientRect().bottom), h: e.firstChild.getBoundingClientRect().height }))); assert.equal(new Set(box.map(b => b.y)).size, 1); assert.ok(box[3].h < box[1].h && Math.abs(box[1].h - box[2].h) < .5); // the height is the suggested income: both grace phases use the payment after it ends
  const shares = await p.$$eval('.pb > p', l => l.slice(1).map(e => +e.textContent.match(/房貸占 (\d+)%/)[1])); assert.deepEqual(shares.slice(1), [33, 33]); assert.ok(shares[0] < 25); assert.deepEqual(await p.$$eval('.pay h3', l => l.map(e => e.textContent)), ['先準備', '3 年寬限期', '無寬限期']);
  assert.deepEqual(await p.$$eval('.pbs i', l => [...new Set(l.map(e => e.className[0]))].join('')), 'ogp'); // one hue per group
  // The agent fee is the maximum, with a mark for buying from the builder directly.
  const paidFee = await p.$eval('.pb', e => e.textContent).then(t => [t.match(/合計([\d,.]+) 萬/)[1], t.match(/＊仲介費，直接向建商買則無，合計 ([\d,.]+) 萬/)[1]].map(v => +v.replaceAll(',', ''))); assert.ok(Math.abs(paidFee[0] - paidFee[1] - 158) <= 1); await visit(p, 'sell'); assert.match(await p.$eval('[data-more="seller"]', e => e.textContent), /仲介費最多 316 萬元/); await visit(p, 'buy');
  assert.equal(await p.evaluate(() => [...document.querySelectorAll('.pb *')].every(e => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === 'inline')), true, 'labels fit');
  const loan = await text(p, '[data-more="buyer"]'), won = re => +loan.match(re)[1].replaceAll(',', ''), after = won(/每月房貸從 [\d,]+ 元變成 ([\d,]+) 元/); assert.ok(after > won(/每月房貸從 ([\d,]+) 元變成/)); assert.match(await text(p, '.plan'), /30 年總利息：3 年寬限期 [\d,]+ 萬元，無寬限期 [\d,]+ 萬元。有寬限期多 [\d,]+ 萬元/);
  assert.ok(Math.abs(+(await text(p, '.pb:nth-child(2) > b')).replace(/[^\d.]/g, '') * 1e4 - after * 3) <= 1600); await fits(p);
  // What the price buys, in three kinds of homes; thin samples say so.
  await slide(2300); assert.deepEqual(await p.$$eval('.homes h4', l => l.map(e => e.firstChild.textContent)), ['預售屋', '新成屋', '中古屋']); assert.match(await text(p, '.homes'), /2 房 1 衛[\s\S]*中古屋903 筆成交3 房 2 衛34%[\s\S]*屋齡約 43 年/);
  // The top three districts come from the live price data, so they follow every import.
  assert.match(await text(p, '.homes'), /中古屋成交前三名大安區　36 件此價位 \d+ 筆，最多是[\s\S]*中山區　24 件[\s\S]*大同區　12 件沒有這一區的房型統計/); assert.match(await text(p, '[data-extra="buyer"]'), /統計 \d{4} 年 \d+ 月到 \d{4} 年 \d+ 月，資料日期 \d{4}\/\d\d\/\d\d/); await fits(p);
  await slide(14000); assert.match(await text(p, '.homes'), /新成屋5 筆成交樣本不足/);
  await slide(8000); assert.deepEqual(await paid(), [4, 4]); assert.match(await text(p, '[data-part="buyer"]'), /央行規定不能有寬限期/); assert.match(await text(p, '.tg'), /不能有寬限期/); assert.doesNotMatch(await text(p, '.plan'), /3 年寬限期/); assert.match(await text(p, '.over'), /貸款最高 4 成.*自備款要多準備約 [\d,]+ 萬元/); assert.match(await p.getAttribute(dl + 'input', 'aria-valuetext'), /已到高價住宅門檻/); await fits(p);
  await p.click(dl + '.mid'); assert.match(await text(p, '[data-say="buyer"]'), new RegExp('^買 ' + price)); assert.equal(await p.$eval('[data-more="buyer"]', e => e.parentElement.open), false); assert.match(await p.$eval('[data-more="buyer"]', e => e.textContent), /自備款[\s\S]*契稅[\s\S]*建議月收入[\s\S]*查不到統一的官方標準/); assert.ok(await p.$$eval('.rel a', l => l.length >= 2 && l.every(e => /^#\w+$/.test(e.getAttribute('href'))))); if (rents) assert.ok(await p.$('#anres .verdict'));
  await visit(p, 'build'); assert.match(await text(p, '[data-say="maker"]'), new RegExp(`^一戶賣 ${price} 萬元，買土地約`));
  // The builder's example building follows the price band. The buyer's price is on another page, and both pages share it.
  const deal = async () => { await visit(p, 'buy'); const v = await text(p, dl + 'output'); await visit(p, 'build'); return v; }, buyAt = async v => { await visit(p, 'buy'); await slide(v); await visit(p, 'build'); };
  const make = v => p.$eval('[data-dial="make"] input', (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }, v), model = () => text(p, '.model');
  // Homes have a fixed size and parking per layout; the price picks the most common layout, and a chosen layout stays while the price suits it.
  const lay = () => p.$eval('.lay [aria-pressed="true"]', e => e.dataset.lay), size = () => p.$$eval('.lay [aria-pressed="true"]', l => l[1]?.dataset.lay), choose = k => p.click(`[data-lay="${k}"]`);
  await make(2500); assert.equal(await lay(), '2-1'); assert.match(await model(), /賣一戶 2 房 1 衛[\s\S]*不含/); const say = await text(p, '[data-say="maker"]');
  await choose('2-2'); assert.equal(await lay(), '2-2'); assert.match(await model(), /1 個，共 [\d.]+ 坪、\d+ 萬元/); assert.notEqual(await text(p, '[data-say="maker"]'), say); await make(3200); assert.equal(await lay(), '2-2');
  await make(3700); await choose('3-2'); assert.equal(await size(), '3-2/0'); assert.match(await model(), /32\.7 坪，不含車位/); await choose('3-2/2'); assert.deepEqual([await size(), await deal()], ['3-2/2', '6,400 萬元']); assert.match(await model(), /46\.5 坪[\s\S]*鋼骨鋼筋混凝土造/);
  await choose('1'); assert.equal(await deal(), '1,900 萬元'); assert.equal(await lay(), '1');
  await make(6000); assert.equal(await lay(), '3-2'); assert.equal(await p.$$eval('[data-lay="4-3"]', l => l.length), 0); await fits(p);
  assert.equal(await p.$$eval('[data-more="maker"] .models tr', l => l.length), 8 + 7); assert.match(await p.$eval('[data-more="maker"]', e => e.textContent), /2025 年 9 月到 2026 年 8 月成交，匯入新資料時會自動更新[\s\S]*平面車位一個約 320 萬元，機械車位約 230 萬元。套房或 1 房有 82% 沒買車位，3 房 2 衛有 6% 沒買/);
  // One price for both: the builder follows the buyer and stops at the threshold, and moving the builder moves the buyer.
  const at = k => p.$eval(`[data-dial="${k}"] output`, e => e.textContent);
  assert.equal(await deal(), '6,000 萬元'); await buyAt(12000); assert.equal(await at('make'), '8,000 萬元'); assert.match(await text(p, '[data-part="maker"] .over'), /「我想買房」選的是 12,000 萬元.*停在最高價 8,000 萬元/);
  await p.click('[data-dial="make"] [data-by="1"]'); assert.equal(await deal(), '12,000 萬元'); await p.click('[data-dial="make"] [data-by="-1"]'); assert.deepEqual([await deal(), await at('make')], ['7,900 萬元', '7,900 萬元']);
  await buyAt(600); assert.equal(await at('make'), '1,000 萬元'); await p.click('[data-dial="make"] .mid'); assert.equal(await deal(), price + ' 萬元');
  assert.match(await text(p, '#page'), /總價沿用「我想買房」選的價格，最高到央行高價住宅門檻 8,000 萬元/);
  if (!rents) { await p.click('#menu [aria-haspopup]'); assert.equal((await text(p, '#want')).includes('比較買或租'), false); continue; }
  await visit(p, 'buy');
  await p.click('#ancity [data-k="新北市"]'); assert.equal(await p.getAttribute('[data-dial="deal"] input', 'max'), '14000'); await visit(p, 'rent'); assert.equal(await text(p, '[data-say="tenant"]'), '月租 40,000 元，簽約時最多準備 180,000 元，之後每個月 40,000 元。'); await p.click('[data-dial="rent"] [data-by="1"]'); await fits(p); await visit(p, 'let'); assert.match(await text(p, '[data-say="owner"]'), /^月租 41,000 元/); await p.click('[data-dial="rent"] .mid'); await fits(p); await visit(p, 'rent');
  // Homes by rent budget: only with the rents by kind; the slider, the kind, the household and the subsidy all move the districts.
  assert.equal(await p.$$eval('#rhlist', l => l.length), rents === 'pooled' ? 1 : 0);
  if (rents === 'pooled') {
    const budget = v => p.$eval('[data-dial="rent"] input', (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }, v), kind = () => p.$eval('#rhkinds [aria-pressed="true"]', e => e.dataset.kind), say = () => text(p, '#rhsay');
    await budget(25000); assert.equal(await kind(), 'two'); assert.equal(await say(), '每月 25,000 元找 2 房，新北市有 8 區過半的租約在預算內，例如淡水區、汐止區、三峽區。另外 5 區要挑比較便宜的。');
    await p.check('#rhadd'); assert.match(await say(), /加上補貼找 2 房，新北市有 10 區/); assert.match(await text(p, '#rhsub'), /最多補貼 2,880 元.*11 個較遠的區是 2,400 元/); await fits(p);
    await p.selectOption('#rhpeople', '3'); assert.equal(await p.$('#rhkids'), null); await p.selectOption('#rhwho', 'baby'); await p.selectOption('#rhkids', '1'); assert.match(await text(p, '#rhsub'), /最多補貼 8,000 元[\s\S]*低於 62,125 元，3 人合計一年低於 223\.6 萬元/);
    await p.selectOption('#rhpeople', '1'); assert.equal(await p.$eval('#rhwho', e => e.value), 'young'); await p.uncheck('#rhadd');
    await p.click('#rhkinds [data-kind="four"]'); await budget(5000); assert.equal(await kind(), 'four'); assert.match(await say(), /各區都不容易/); assert.equal(await p.$eval('[data-rhno]', e => e.open), true); await fits(p); await shot(p, name + '-rent');
  }
  // Landlord: five ways to let, two sliders and a tax rate; the social programme closes above its rent cap, and wrong input is named.
  await visit(p, 'let'); const ll = () => text(p, '[data-say="landlord"]'), bar = () => p.$$eval('.lr', l => l.map(e => e.className)), setTo = (k, v) => p.$$eval(`[data-dial="${k}"] input`, (l, v) => { l[0].value = v; l[0].dispatchEvent(new Event('input')); }, v), rates = () => p.$$eval('.lr:not(.off) h3 b', l => l.map(e => parseFloat(e.textContent)));
  await setTo('rent', 30000); await setTo('home', 1500); assert.match(await ll(), /^毛投報率 2\.40%，自己出租扣完後約 1\.\d\d%，一年留下 [\d.]+ 萬元。/); assert.deepEqual(await bar(), ['lr', 'lr', 'lr', 'lr', 'lr']);
  const low = await rates(); await p.click('[data-rate="40"]'); assert.ok((await rates()).every((v, i) => v < low[i])); assert.match(await text(p, '.lt'), /超過 519 萬元/); await p.click('[data-rate="12"]'); assert.deepEqual(await rates(), low);
  await setTo('rent', 36000); assert.deepEqual(await bar(), ['lr', 'lr', 'lr', 'lr off', 'lr off']); assert.match(await text(p, '.lr.off'), /上限 35,000 元/); assert.equal(await p.$eval('[data-dial="home"] output', e => e.textContent), '1,500 萬元');
  for (const v of [150000, 5000]) { await setTo('rent', v); assert.equal(await p.evaluate(() => /NaN|undefined|Infinity/.test(document.querySelector('#page').innerHTML)), false); await fits(p); }
  await setTo('rent', 30000); await p.click('#ll-adv summary'); await p.fill('#ll-vacancy', '13'); assert.match(await text(p, '[data-part="landlord"]'), /請檢查「每年空租」/); await p.fill('#ll-vacancy', '12'); assert.match(await ll(), /扣完後約 −/); await p.uncheck('#ll-filed'); await p.selectOption('#ll-tier', '3'); assert.match(await p.$eval('[data-more="landlord"]', e => e.textContent), /房屋稅率4\.8%/);
  await p.click('#ll-reset'); assert.deepEqual(await rates(), low); await fits(p); await shot(p, name + '-landlord');
  { const [d] = await Promise.all([p.waitForEvent('download'), p.click('#ancsv')]); assert.match(readFileSync(await d.path(), 'utf8'), /房東：自己出租，淨投報率,1\.\d+/); }
  for (const k of ['rent', 'home']) await p.click(`[data-dial="${k}"] .mid`);
  await visit(p, 'cmp'); assert.equal(await p.$$eval('#angap circle', l => l.length), 7); assert.equal(await p.$eval('.block h2', e => e.textContent), '買和租，哪個比較省'); await fits(p); await shot(p, name + '-cmp');
  // District yields need the four-quarter rents; districts with few leases are left out.
  assert.deepEqual(await p.$$eval('.dr:not(.h)', l => l.map(e => e.textContent.slice(0, 3))), rents === 'pooled' ? ['板橋區', '林口區'] : []);
  // Understandable without typing: a verdict, two lines and three price scenarios; the inputs are folded away.
  assert.equal(await p.$eval('#anadv', e => e.open), false); assert.equal(await p.$$eval('#anscene button', l => l.length), 3); assert.equal(await p.$$eval('#ancost path', l => l.length), 2);
  await p.click('#anscene [data-k="zero"]'); assert.match(await text(p, '.verdict'), /^房價不漲時，/); assert.match(await text(p, '#anres'), /不用繳房地合一稅/); assert.match(await text(p, '#anres'), rents === 'pooled' ? /租 37,500 元/ : /租 48,000 元/); assert.equal(await p.$$eval('#anres tbody tr', l => l.length), 3);
  await p.click('#anadv summary'); await p.fill('#an-up', '-3'); assert.equal(await text(p, '.verdict'), '每年跌 3%（自訂）時，20 年內都是租比較省。'); assert.equal(await p.$('#ancost circle'), null); await p.fill('#an-price', '2400'); await p.fill('#an-yield', '4.8'); await p.fill('#an-up', '3'); assert.match(await text(p, '#anres'), /租 96,000 元/); assert.match(await text(p, '.verdict'), /^每年漲 3%（自訂）時，住滿.*買/); assert.equal(await p.$$eval('#ancost circle', l => l.length), 1); await fits(p);
  // Capital gains tax: part of the buying line, and the own-home relief can be switched off.
  assert.match(await text(p, '#anres'), /已含房地合一稅：住 5 年就賣約 \d+ 萬元，住滿 6 年不用繳/); await p.uncheck('#an-self'); assert.match(await text(p, '#anres'), /住滿 6 年約 \d+ 萬元/); await p.check('#an-self'); assert.match(await text(p, '#anres'), /住滿 6 年不用繳/);
  await p.fill('#an-ltv', '120'); assert.match(await text(p, '#anres'), /請檢查「貸款成數」/); await p.click('#anreset'); assert.equal(await p.$$eval('#anscene button', l => l.length), 3);
  const [d9] = await Promise.all([p.waitForEvent('download'), p.click('#ancsv')]); assert.equal(d9.suggestedFilename(), 'housing-buy-or-rent-newtaipei.csv');
  await p.evaluate(() => { location.hash = 'quality'; }); await p.waitForTimeout(100); assert.match(await text(p, '#page'), /房租指數與物價/); await fits(p);
}
// Buyer by district: ratio and rate follow the district, the starting price too when it has enough deals, and a price set by hand stays for comparison.
for (const width of [1280, 360]) {
  p = await browser.newPage({ viewport: { width, height: 800 } }); p.on('pageerror', e => errors.push(e.message));
  const routes = structuredClone(analysisRoutes('pooled')), loans = (ltv, ratio, n) => ({ loan: 10 * ltv * 20, appraisal: 20000, ltv, ratio, rate: 2.5, n });
  routes.mortgage.districts = { period: '2026Q3', price_period: '2026Q2', source_url: 'https://www.jcic.org.tw/', areas: { 台北市: loans(70, 101, 3000), 大安區: { ...loans(60, 100, 300), price: 99, deals: 20 }, 新北市: loans(72, 101, 9000), 板橋區: { ...loans(75, 97.5, 900), price: 57.75, deals: 1900 }, 三芝區: loans(65, 99, 12) } };
  for (const [k, json] of Object.entries(routes)) await p.route('**/api/v1/' + k, r => r.fulfill({ json }));
  await p.goto(S + '#buy'); await p.waitForSelector('#anplace'); const deal = () => text(p, '[data-dial="deal"] output'), down = () => p.$eval('[data-more="buyer"]', e => e.textContent.match(/自備款([\d,]+) 萬元([\d.]+)%/).slice(1)), pick = a => p.selectOption('#anplace', a);
  assert.equal(await p.$$eval('#anplace option:not([disabled])', l => l.length), 2); assert.equal(await p.$('.placefit'), null); assert.match(await text(p, '#placenote'), /^預設是台北市 30 坪的中位數總價/);
  await pick('大安區'); assert.deepEqual(await down(), ['720', '40.0']); assert.equal(await deal(), '1,800 萬元'); assert.match(await text(p, '#placenote'), /大安區的成交太少，所以用全市的價格/); assert.match(await text(p, '[data-say="buyer"]'), /^在大安區買 1,800 萬元/); assert.equal(await p.$eval('#placenote details', e => e.open), false); await p.click('#placenote summary'); assert.match(await text(p, '.placefit'), /貸款占鑑價（成數）\s*60\.0%\s*70\.0%/); await fits(p);
  await pick(''); assert.equal(await p.$('.placefit'), null); assert.notEqual((await down())[1], '40.0');
  await p.click('#ancity button:nth-child(2)'); await pick('板橋區'); assert.match(await text(p, '#placenote'), /^預設是板橋區 30 坪[^。]*2026 年第 2 季[^。]*1,733 萬元/); assert.equal(await deal(), '1,700 萬元'); assert.match(await text(p, '#placenote'), /鑑價平均比成交價低/); assert.equal((await down())[1], '25.0');
  await p.click('[data-dial="deal"] [data-by="1"]'); const own = await deal(); await pick('三芝區'); assert.equal(await deal(), own); assert.match(await text(p, '#placenote'), /只有 12 筆貸款/); assert.equal((await down())[1], '35.0'); await fits(p);
  await p.click('#ancity button:nth-child(1)'); assert.equal(await p.$eval('#anplace', e => e.value), ''); await p.click('#ancity button:nth-child(2)'); assert.equal(await p.$eval('#anplace', e => e.value), '三芝區'); await p.close();
}
// Seller: what is left after the fee, both taxes and the loan. The estimates follow the holding period until a slider is moved, and own land figures replace the estimates.
for (const width of [1280, 360]) {
  p = await browser.newPage({ viewport: { width, height: 800 } }); p.on('pageerror', e => errors.push(e.message));
  for (const [k, json] of Object.entries(analysisRoutes('pooled'))) await p.route('**/api/v1/' + k, r => r.fulfill({ json })); await p.route('**/api/v1/land', landRoute);
  await p.goto(S + '#sell'); await p.waitForSelector('[data-dial="held"]'); const out = k => text(p, `[data-dial="${k}"] output`), slide = (k, v) => p.$eval(`[data-dial="${k}"] input`, (e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }, v), say = () => text(p, '[data-say="seller"]'), more = () => p.$eval('[data-more="seller"]', e => e.textContent), here = () => p.$$eval('.mk.here span', l => l.map(e => e.textContent));
  assert.equal(await out('held'), '8 年'); assert.match(await say(), /^賣 [\d,]+ 萬元，實拿約 [\d,]+ 萬元。$/); assert.deepEqual(await here(), ['自住滿 6 年']); assert.equal(await p.$eval('#selladv', e => e.open), false);
  const [cost, debt] = [await out('cost'), await out('debt')]; await slide('held', 3); assert.notDeepEqual([await out('cost'), await out('debt')], [cost, debt]);
  await slide('deal', 2000); await slide('cost', 1500); await slide('debt', 600); await slide('held', 4.5); assert.deepEqual([await out('cost'), await out('debt')], ['1,500 萬元', '600 萬元']); assert.deepEqual(await here(), ['超過 2 年到 5 年']); assert.match(await text(p, '[data-part="seller"]'), /再等 1\.5 年，自住滿 6 年後才賣/);
  await p.uncheck('#sl-self'); assert.match(await text(p, '[data-part="seller"]'), /再等 0\.5 年，持有超過 5 年後才賣/);
  await p.click('#selladv summary'); await p.fill('#sl-area', '10'); await p.fill('#sl-now', '200000'); await p.fill('#sl-then', '1000'); assert.match(await more(), /土地現值 200 萬元（你填的）減掉買進時的 1\.0 萬元（你填的）/); assert.match(await more(), /一般 40%/); assert.equal(await p.$eval('#sl-area', e => e === document.activeElement || e.value === '10'), true); await fits(p);
  // The parts of the bar add up to the price.
  const parts = await p.$eval('[data-part="seller"] .stk svg', e => e.getAttribute('aria-label').split('：')[1].split('；').map(t => +t.match(/([\d,.]+) 萬元/)[1].replaceAll(',', ''))); assert.equal(parts.length, 5); assert.ok(Math.abs(parts.reduce((a, b) => a + b) - 2000) <= 2);
  await p.click('#sellreset'); assert.equal(await p.inputValue('#sl-area'), ''); assert.match(await more(), /估計值/);
  await slide('held', 20); assert.match(await text(p, '[data-part="seller"]'), /不用繳房地合一稅[\s\S]*適用舊制/); assert.equal(await p.isVisible('#sl-house'), true); await slide('debt', 3000); assert.match(await say(), /不夠付清貸款和費用，還要補約 [\d,]+ 萬元/); await fits(p); await shot(p, 'seller-' + width);
  await p.click('#ancity [data-k="新北市"]'); assert.equal(await out('held'), '8 年'); assert.equal(await p.isChecked('#sl-self'), false); await p.close();
}
// 「我想🔍」: a dialog of roles, questions and districts. Picking one closes it and opens the page and tab; the role and city are kept for the next visit.
for (const width of [1280, 360]) {
  p = await browser.newPage({ viewport: { width, height: 740 } }); p.on('pageerror', e => errors.push(e.message)); const h1 = () => text(p, '#h1'), pressed = id => text(p, `#${id} [aria-pressed="true"]`), choose = async t => { await p.click('#menu [aria-haspopup]'); await p.click(`#want button:has(b:text-is("${t}"))`); await p.waitForFunction(() => !document.querySelector('#want').open); };
  for (const [k, json] of Object.entries({ ...analysisRoutes('pooled'), types: typeData })) await p.route('**/api/v1/' + k, r => r.fulfill({ json })); await p.route('**/api/v1/prices*', priceRoute);
  await p.goto(S); await p.waitForSelector('[data-say="buyer"]'); await p.waitForLoadState('networkidle'); const first = await p.$eval('#menu button', e => [e.textContent, e.getBoundingClientRect().left < innerWidth / 3]); assert.deepEqual(first, ['我想🔍', true]);
  await p.click('#menu [aria-haspopup]'); assert.equal(await p.$eval('#want', e => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth), true, 'the choices fit without scrolling'); assert.deepEqual((await p.$$eval('#want .wl:not(.small) b', l => l.map(e => e.textContent))), ['買房', '賣房', '租房', '出租', '蓋房', '比較買或租']); assert.equal(await p.$eval('#want [aria-current]', e => e.querySelector('b').textContent), '買房'); await shot(p, 'want-' + width);
  await p.keyboard.press('Escape'); assert.equal(await p.isVisible('#want'), false); await p.click('#menu [aria-haspopup]'); await p.mouse.click(5, 735); assert.equal(await p.isVisible('#want'), false); await p.click('#menu [aria-haspopup]'); await p.click('#wantx'); assert.equal(await p.isVisible('#want'), false);
  await choose('賣房'); assert.equal(await h1(), '我想賣房'); await p.click('#ancity [data-k="新北市"]'); await choose('各區租金'); assert.equal(await p.evaluate(() => location.hash), '#overview'); assert.equal(await pressed('topic'), '租金'); await choose('成交量'); assert.equal(await pressed('topic'), '交易量'); await choose('各區房價'); assert.equal(await pressed('topic'), '房價'); // same page, other tab
  await p.click('#menu [aria-haspopup]'); await p.selectOption('#wantarea', '1/大安區'); await p.click('#wantgo'); assert.match(await h1(), /^大安區/); assert.equal(await pressed('city'), '台北市');
  await choose('政策影響'); assert.equal(await h1(), '連動與政策'); assert.equal(await text(p, '#sub [aria-current]'), '連動與政策'); await fits(p);
  await p.goto(S); await p.waitForSelector('[data-say="seller"]'); assert.equal(await h1(), '我想賣房'); assert.equal(await pressed('ancity'), '新北市');
  // Two related pages share a tab and switch above the title.
  await p.close(); p = await browser.newPage({ viewport: { width, height: 740 } }); p.on('pageerror', e => errors.push(e.message)); await p.route('**/api/v1/types', r => r.fulfill({ json: typeData })); await p.route('**/api/v1/index', indexRoute); await p.goto(S + '#types'); await p.waitForSelector('#twin'); await visit(p, 'types'); await p.click('#twin [data-k="index"]'); await p.waitForFunction(() => shown === 'index'); assert.equal(await h1(), '價格指數'); assert.equal(await text(p, '#sub [aria-current="page"]'), '房價'); await fits(p); await p.close();
}
// Home: opens without a hash, asks for its own data first, and the overview stays one click away.
p = await browser.newPage({ viewport: { width: 360, height: 800 } }); p.on('pageerror', e => errors.push(e.message));
let open; const shut = new Promise(r => { open = r; }), order = []; p.on('request', r => { if (/api\/v1/.test(r.url())) order.push(r.url().split('/v1/')[1]); });
for (const [k, json] of Object.entries(analysisRoutes(true))) await p.route('**/api/v1/' + k, async r => { await shut; await r.fulfill({ json }); });
await p.goto(S); await p.waitForFunction(() => /D1/.test(document.querySelector('.stamp').textContent)); assert.equal(await text(p, '#h1'), '我想買房'); assert.match(await text(p, '#page'), /資料載入中/); assert.equal(await p.isVisible('#ovw'), false); await fits(p);
open(); await p.waitForSelector('[data-say="buyer"]'); assert.deepEqual(await p.$$eval('#menu button', l => l.slice(0, 2).map(e => e.textContent)), ['我想🔍', '市場總覽']); assert.equal(await text(p, 'nav [aria-current="page"]'), '我想🔍');
await p.waitForLoadState('networkidle'); assert.deepEqual(order.slice(0, 8).sort(), ['index', 'mortgage', 'prices', 'rents', 'series', 'snapshot', 'supply', 'transfers']); assert.equal(new Set(order).size, order.length, 'each API is read once: ' + order);
await p.click('#menu button:nth-child(2)'); await p.waitForSelector('#ctl'); assert.equal(await p.evaluate(() => location.hash), '#overview'); assert.match(await text(p, '#h1'), /3,800 棟/); assert.equal(await p.isVisible('#ctl'), true);
await p.goBack(); await p.waitForSelector('[data-say="buyer"]'); assert.equal(await text(p, '#h1'), '我想買房');
// A direct link to the overview opens at the top of the page.
p = await page(S + '#overview', { width: 360, height: 800 }); assert.equal(await p.evaluate(() => scrollY), 0);
// Without its data the home page is the overview.
p = await page(S, { width: 360, height: 800 }); await p.waitForFunction(() => /3,800 棟/.test(document.querySelector('#h1').textContent)); assert.equal(await text(p, 'nav [aria-current="page"]'), '市場總覽');
// Loading order: the overview does not wait for the other pages, a page still loading says so, and a failed page can be retried.
p = await browser.newPage({ viewport: { width: 360, height: 800 } }); p.on('pageerror', e => errors.push(e.message));
let release, down = true; const held = new Promise(r => { release = r; }), asked = [];
p.on('request', r => { if (/api\/v1/.test(r.url())) asked.push(r.url().split('/v1/')[1]); });
await p.route('**/api/v1/transfers', async r => { await held; await moveRoute(r); }); await p.route('**/api/v1/rents', rentRoute);
await p.route('**/api/v1/land', r => down ? r.fulfill({ status: 503, body: '' }) : landRoute(r));
await p.goto(S + '#overview'); await p.waitForFunction(() => /D1/.test(document.querySelector('.stamp').textContent)); assert.match(await text(p, '#h1'), /3,800 棟/);
await p.click('#topic [data-k="rent"]'); await p.click('#what [data-k="ry"]');
await p.evaluate(() => { location.hash = 'causes'; }); await p.waitForSelector('.load'); assert.match(await text(p, '#page'), /資料載入中/); assert.match(await text(p, 'nav [aria-current="page"]'), /繼承與法拍/); await fits(p);
release(); await p.waitForSelector('svg.sup path', { state: 'attached' }); assert.doesNotMatch(await text(p, '#page'), /個百分點/); // the yield's unit stays on the overview
await p.waitForLoadState('networkidle'); assert.equal(new Set(asked).size, asked.length, 'each API is read once: ' + asked);
await p.evaluate(() => { location.hash = 'land'; }); await p.waitForSelector('#again'); assert.match(await text(p, '#page'), /暫時讀不到/); await fits(p);
down = false; await p.click('#again'); await p.waitForSelector('svg.sup rect', { state: 'attached' }); assert.equal(await p.$('#again'), null);
// Series endpoint failing alone: keep D1 snapshot, show its two periods.
p = await browser.newPage(); p.on('pageerror', e => errors.push(e.message));
await p.route('**/api/v1/series', r => r.fulfill({ status: 500, body: '' })); await p.goto(S + '#overview'); await p.waitForFunction(() => /D1/.test(document.querySelector('.stamp').textContent));
assert.match(await text(p, '#h1'), /3,800 棟/);
// Static only: API missing, keep bundled snapshot with original periods and say so.
p = await page('http://localhost:8788/', { width: 1280, height: 900 });
assert.match(await text(p, '.stamp'), /資料快照　2026-12-18　·　資料介面受阻/);
assert.match(await text(p, '#h1'), /2026 年 11 月/);
await browser.close();
assert.deepEqual(errors, []);
console.log('UI checks passed');
