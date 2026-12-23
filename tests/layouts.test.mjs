import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch } from '../src/store.js';
import { layoutProblem } from '../src/layouts.js';
import { runFetch } from '../tools/fetch-sources.mjs';
import { parseLvrCsv } from '../tools/lvr.mjs';
import { buildLayoutBatch, layoutStart, layoutKey, LAYOUT_GRID } from '../tools/layouts.mjs';

const PING = 3.305785, COLS = ['鄉鎮市區', '交易標的', '交易年月日', '交易筆棟數', '建物型態', '主要用途', '建築完成年月', '建物移轉總面積平方公尺', '建物現況格局-房', '建物現況格局-衛', '總價元', '車位類別', '車位移轉總面積平方公尺', '車位總價元', '備註', '編號'];
const HEAD = { a: [...COLS, '主建物面積', '附屬建物面積', '陽台面積'].join(','), b: [...COLS, '建案名稱', '解約情形'].join(',') };
let serial = 0;
// ping: without parking; total in 萬元, with parking; cars: spaces of 10 坪 and 200 萬元 in all.
const row = (kind, { area = '大安區', type = '住宅大樓(11層含以上有電梯)', sold = '1150510', built = kind === 'b' ? '' : '1000101', ping = 30, rooms = 3, baths = 2, total = 3000, cars = 0, split = true, note = '', project = '甲案', homes = 1 } = {}) =>
  [area, cars ? '房地(土地+建物)+車位' : '房地(土地+建物)', sold, `土地1建物${homes}車位${cars}`, type, '住家用', built, (ping + (cars ? 10 : 0)) * PING, rooms, baths, total * 1e4, cars ? '坡道平面' : '', cars && split ? 10 * PING : 0, cars && split ? 2e6 : 0, note, 'L' + ++serial, ...(kind === 'b' ? [project, ''] : [ping * PING * .6, 0, ping * PING * .06])].join(',');
const deals = (kind, rows, city = 'a') => parseLvrCsv([HEAD[kind], 'english', ...rows].join('\n'), `${city}_lvr_land_${kind}.csv`, '', { layout: true });
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const At = { to: '2026-08', fetched_at: '2026-12-23T07:00:00Z' }, ntpc = () => deals('b', many(3, () => row('b', { area: '板橋區' })), 'f');
const band = (doc, city, seg, price) => doc.homes[city][seg].at[LAYOUT_GRID.findIndex(g => g * 1.05 > price)];
const real = () => JSON.parse(readFileSync(new URL('./fixtures/layouts-202608.json', import.meta.url), 'utf8'));

test('layout fields are read only when asked, and only for one flat', () => {
  assert.equal(parseLvrCsv([HEAD.a, 'e', row('a')].join('\n'), 'a_lvr_land_a.csv')[0].home, undefined);
  const [flat, house, two, park, lost] = deals('a', [row('a'), row('a', { type: '透天厝' }), row('a', { homes: 2 }), row('a', { cars: 1 }), row('a', { cars: 1, split: false })]);
  assert.ok(Math.abs(flat.home.ping - 30) < 1e-9); assert.ok(Math.abs(flat.home.common - .34) < 1e-9); assert.deepEqual([house.home, two.home], [null, null]);
  assert.ok(Math.abs(park.home.ping - 30) < 1e-9); assert.deepEqual([park.home.cars, park.home.carPrice, lost.home.ping], [1, 200, null]);
  assert.deepEqual([[0, 1], [1, 1], [2, 1], [0, 0], [1, 2]].map(([rooms, baths]) => layoutKey({ rooms, baths })), ['1', '1', '2-1', '0-0', '1-2']);
  assert.throws(() => parseLvrCsv([HEAD.a.replace('交易筆棟數', 'x'), 'e'].join('\n'), 'a_lvr_land_a.csv', '', { layout: true }), /lacks column/);
});

test('twelve months; layouts per price, blanks apart, thin samples left out', () => {
  assert.equal(layoutStart('2026-08'), '2025-09');
  const old = deals('a', [...many(40, () => row('a')), ...many(10, () => row('a', { rooms: 2, baths: 1, ping: 20, cars: 1 })), ...many(2, () => row('a', { rooms: 4, area: '中正區' })), row('a', { rooms: 0, baths: 0 }), row('a', { sold: '1140831' }), row('a', { sold: '1150901' })]);
  const b = buildLayoutBatch([...old, ...deals('b', many(9, () => row('b'))), ...ntpc()], At), h = b.doc.homes['台北市'].existing;
  assert.deepEqual([h.all, h.blank, b.expect.total], [52, 1, 53 + 9 + 3]); assert.equal(layoutProblem(b.doc, b.rows, b.period), null);
  const [n, top] = band(b.doc, '台北市', 'existing', 3000); assert.equal(n, 52); assert.deepEqual(top, [['3-2', 40, 30, 30, 30, 0, 15], ['2-1', 10, 20, 20, 20, 100, 15]]); // 4-2 has two deals
  const i = h.at.findIndex(x => x[0] === 52); assert.deepEqual(h.areas['大安區'][i], [50, '3-2', 40, 30, 15]); assert.deepEqual(h.areas['中正區'][i], [2]);
  assert.deepEqual(band(b.doc, '台北市', 'presale', 3000), [9, []]);
});

test('builder: three sizes from 200 deals, usual parking, common-area share from finished homes', () => {
  const pre = deals('b', [...many(210, i => row('b', { ping: 24 + 6 * (i % 3) + (i - 105) / 1e4, total: 2600 + 500 * (i % 3), cars: +(i % 3 > 0), project: '案' + i % 10 })), ...many(20, i => row('b', { rooms: 2, baths: 1, ping: 18, total: 1500, project: '乙' }))]);
  const { doc } = buildLayoutBatch([...pre, ...deals('a', many(4, () => row('a', { built: '1140901' }))), ...ntpc()], At), [two, three] = doc.builder['台北市'].layouts;
  assert.deepEqual([two.key, two.deals, two.cases, two.sizes.length, two.share], ['2-1', 20, 1, 1, null]);
  assert.deepEqual([three.key, three.cases, three.cars, three.bundle, three.share], ['3-2', 10, [33, 67, 0], [0, 10], [34, 4]]);
  assert.deepEqual(three.sizes.map(s => [s.ping, s.spaces, s.car, s.unit[1]]), [[24, 0, null, 108.3], [30, 1, [10, 200], 96.7], [36, 1, [10, 200], 94.4]]);
  assert.equal(three.sizes[0].at.length, 18); assert.equal(three.sizes[0].at[17], 70); assert.deepEqual(doc.builder['台北市'].flat, [200, 140]); assert.equal(doc.builder['台北市'].lift, null);
  assert.throws(() => buildLayoutBatch(pre, At), /新北市 has no presale layouts/);
});

test('sizes that cannot be told apart stay one size', () => {
  const { doc } = buildLayoutBatch([...deals('b', many(210, () => row('b'))), ...ntpc()], At); assert.equal(doc.builder['台北市'].layouts[0].sizes.length, 1);
});

test('doc check: the real one passes; other text, wrong counts and wrong shapes are refused', () => {
  const ok = real(); assert.equal(layoutProblem(ok.doc, ok.rows, ok.period), null); assert.ok(JSON.stringify(ok).length < 100e3);
  const bad = (f, want) => { const x = real(); f(x.doc, x); assert.match(layoutProblem(x.doc, x.rows, x.period) || 'none', want); };
  bad(d => { d.homes['台北市'].existing.at[8][1][0][0] = '<b>'; }, /prices/); bad(d => { d.homes['台北市'].existing.areas['<img>'] = []; }, /districts/);
  bad(d => { d.homes['新北市'].presale.areas['大安區'] = d.homes['新北市'].presale.areas['板橋區']; }, /districts/); bad((d, x) => { x.rows[0].value++; }, /count/);
  bad(d => { d.builder['台北市'].layouts[0].unit[1] = '99'; }, /layouts/); bad(d => { d.builder['台北市'].layouts[0].sizes[0].note = 1; }, /layouts/); bad(d => { d.extra = 1; }, /shape/); bad(d => { d.to = '2026-07'; }, /months/); bad(d => { d.grid[3] = 1; }, /grid/);
});

test('import and read back: the newest batch replaces the whole document', async () => {
  const db = openD1(); migrate(db); const get = async () => (await worker.fetch(new Request('https://h.test/api/v1/layouts'), { HOUSING_DB: db })).json();
  assert.equal((await get()).complete, false);
  const first = buildLayoutBatch([...deals('b', many(9, () => row('b'))), ...deals('b', [row('b', { rooms: 4 })]), ...ntpc()], At), next = buildLayoutBatch([...deals('b', many(10, () => row('b'))), ...ntpc()], At);
  assert.equal((await importBatch(db, first)).status, 'verified'); assert.deepEqual((await get()).builder['台北市'].layouts.map(l => l.key), ['3-2', '4-2']);
  // Same counts, other layouts: no new observation, but the page must follow.
  const r = await importBatch(db, next); assert.deepEqual([r.status, r.new_revisions], ['verified', 0]);
  const d = await get(); assert.deepEqual(d.builder['台北市'].layouts.map(l => l.key), ['3-2']); assert.deepEqual([d.period, d.from, d.to], ['2026-08', '2025-09', '2026-08']); assert.match(d.source_url, /plvr/);
  await assert.rejects(importBatch(db, { ...next, batch_id: 'x-no-doc', doc: undefined }), /doc_not_expected_or_missing/); await assert.rejects(importBatch(db, { ...next, batch_id: 'x-bad-doc', doc: { ...next.doc, to: 'x' } }), /bad_doc/);
  assert.equal((await get()).batch_seq, d.batch_seq);
});

test('fetch: one batch for the newest month, reading twelve months back, only when the site lists it', async () => {
  const asked = [], day = d => { const [y, m, n] = d.split('-'); return `${+y - 1911}年${+m}月${+n}日`; }, packs = { current: ['2026-12-11', '2026-12-20'], 20261211: ['2026-09-11', '2026-12-10'] };
  for (let y = 2024; y <= 2026; y++) for (let s = 1; s <= 4; s++) packs[`${y - 1911}S${s}`] = [s === 1 ? `${y - 1}-12-11` : `${y}-${String(s * 3 - 3).padStart(2, '0')}-11`, `${y}-${String(s * 3).padStart(2, '0')}-10`];
  const fetchImpl = async url => { if (url.includes('ajax_list')) return new Response("downloadLast('20261211')"); const k = /season=(\w+)/.exec(url)?.[1] || (url.includes('type=history') ? '20261211' : 'current'); asked.push(k); return new Response('PK' + k); };
  const csv = (n, k) => [HEAD[n[11]] || HEAD.a, 'e', ...(k === '115S2' && n.endsWith('_b.csv') ? [row('b', { area: n[0] === 'a' ? '大安區' : '板橋區' })] : [])].join('\n');
  const unzip = (buf, names) => { const k = buf.toString().slice(2); return Object.fromEntries(names.map(n => [n, n.endsWith('xml') ? `登記日期 ${day(packs[k][0])}至 ${day(packs[k][1])}之買賣案件` : csv(n, k)])); };
  const run = async listed => { asked.length = 0; const api = async () => ({ status: 200, body: { metrics: ['home_sales', ...listed].map(metric => ({ metric })) } });
    return (await runFetch({ api, fetchImpl, unzip, now: new Date('2026-12-22T06:00:00Z'), sources: ['lvr'], dryRun: true })).sources.lvr; };
  const on = await run(['home_layouts']), mine = on.built.filter(b => b.metric === 'home_layouts'); assert.deepEqual(mine.map(b => [b.period, b.expect.total]), [['2026-08', 2]]);
  assert.ok(asked.includes('114S3')); assert.ok(!asked.includes('114S2'));
  assert.ok(!(await run([])).built.some(b => b.metric === 'home_layouts')); assert.ok(!asked.includes('114S3'));
});
