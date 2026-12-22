import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch } from '../src/store.js';
import { METRICS } from '../src/registry.js';
import { runFetch } from '../tools/fetch-sources.mjs';
import { parseLvrCsv, buildTypeBatches, windowStart } from '../tools/lvr.mjs';

const HEAD = '鄉鎮市區,交易標的,交易年月日,交易筆棟數,建物型態,主要用途,建築完成年月,建物移轉總面積平方公尺,建物現況格局-房,總價元,車位移轉總面積平方公尺,車位總價元,備註,編號,解約情形';
const PING = 3.305785, LIFT = '住宅大樓(11層含以上有電梯)', MID = '華廈(10層含以下有電梯)', WALK = '公寓(5樓含以下無電梯)';
let serial = 0;
// ping: floor area without parking, price per 坪 in 萬元.
const row = ({ area = '大安區', type = LIFT, sold = '1150510', built = '1000101', ping = 30, at = 100, park = false, split = true } = {}) =>
  [area, park ? '房地(土地+建物)+車位' : '房地(土地+建物)', sold, `土地1建物1車位${+park}`, type, '住家用', built, (ping + (park ? 10 : 0)) * PING, 3, Math.round((ping * at + (park ? 200 : 0)) * 1e4), park && split ? 10 * PING : 0, park && split ? 2000000 : 0, '', 'T' + ++serial, ''].join(',');
const csv = rows => [HEAD, 'english header', ...rows].join('\n');
const sale = rows => parseLvrCsv(csv(rows), 'a_lvr_land_a.csv');
const Q = { from: '2026Q2', to: '2026Q2', fetched_at: '2026-12-22T06:00:00Z' };
const cell = (bs, metric, area, segment) => { const r = bs.filter(b => b.metric === metric).flatMap(b => b.rows).find(r => r.area === area && r.segment === segment); return r && [r.value, r.sample].filter(x => x != null); };

test('type, size without parking, and age at the date of sale', () => {
  const [a, b, c, d] = sale([row({ park: true, ping: 24.9, built: '1050601' }), row({ type: WALK, built: '' }), row({ park: true, split: false }), row({ type: MID, built: '1050501' })]);
  assert.equal(a.type, 'tower'); assert.ok(Math.abs(a.size - 24.9) < 1e-9); assert.ok(a.age < 10); assert.ok(Math.abs(a.unit - 100) < 1e-6);
  assert.deepEqual([b.type, b.age], ['walkup', null]); assert.deepEqual([c.size, c.unit], [null, null]); assert.equal(d.type, 'mid'); assert.ok(d.age >= 10);
});

test('each quarter covers four quarters; bands, city medians and counts', () => {
  assert.equal(windowStart('2026Q2'), '2025-07'); assert.equal(windowStart('2021Q2'), '2020-07');
  const bs = buildTypeBatches(sale([row({ at: 100 }), row({ at: 120, type: MID, ping: 14.9 }), row({ at: 60, type: WALK, built: '0650101' }), row({ area: '中正區', at: 200, ping: 50 }), row({ park: true, split: false }), row({ sold: '1140630', at: 400 }), row({ sold: '1150701', at: 400 }), row({ built: '1140101', at: 400 })]), Q);
  assert.deepEqual(cell(bs, 'home_type_price', '大安區', 'lift'), [110, 2]); assert.deepEqual(cell(bs, 'home_type_price', '台北市', 'all'), [110, 4]); // out of window and new homes are left out
  assert.deepEqual(cell(bs, 'home_size_price', '大安區', 'lift-lt15'), [120, 1]); assert.deepEqual(cell(bs, 'home_size_price', '大安區', 'all-s25'), [80, 2]); assert.deepEqual(cell(bs, 'home_size_price', '中正區', 'lift-s50'), [200, 1]);
  assert.deepEqual(cell(bs, 'home_age_price', '大安區', 'walkup-y50'), [60, 1]); assert.equal(cell(bs, 'home_age_price', '大安區', 'lift-y50'), undefined);
  assert.deepEqual(cell(bs, 'home_type_sales', '大安區', 'tower'), [2]); assert.equal(bs.find(b => b.metric === 'home_type_sales').expect.total, 5); // the deal without a split parking space still counts
  assert.ok(bs.every(b => b.rows.length <= 200));
});

test('套房 is not comparable: a stray one is skipped, many are refused', () => {
  const stray = row({ type: '套房(1房1廳1衛)' }), many = Array.from({ length: 100 }, () => row());
  assert.equal(buildTypeBatches(sale([stray, ...many]), Q).find(b => b.metric === 'home_type_sales').expect.total, 100);
  assert.throws(() => buildTypeBatches(sale([stray, row()]), Q), /no comparable type/);
});

test('import and read back: latest, a year ago, five years ago, one area on request', async () => {
  const db = openD1(); migrate(db); const get = async p => { const r = await worker.fetch(new Request('https://h.test' + p), { HOUSING_DB: db }); return [r.status, await r.json()]; };
  assert.equal((await get('/api/v1/types'))[1].complete, false);
  const deals = sale([row({ at: 100 }), row({ sold: '1140510', at: 80 }), row({ sold: '1100510', at: 50 })]);
  for (const b of buildTypeBatches(deals, { ...Q, from: '2021Q2' })) { const r = await importBatch(db, b); assert.equal(r.status, 'verified', JSON.stringify(r.problems)); }
  const [, d] = await get('/api/v1/types');
  assert.deepEqual(d.at, ['2026Q2', '2025Q2', '2021Q2']); assert.equal(d.periods.length, 21);
  assert.deepEqual(d.areas['大安區'].lift, { v: [100, 80, 50], n: [1, 1, 1] }); assert.deepEqual(d.sales['台北市'].tower, [1, 1, 1]); assert.deepEqual(d.sales['平溪區'].walkup, [0, 0, 0]);
  assert.equal(d.series['台北市'].lift.v[4], null); assert.equal(d.series['大安區'], undefined);
  const [, one] = await get('/api/v1/types?area=' + encodeURIComponent('大安區')); assert.deepEqual([one.series['大安區'].lift.v[0], one.series['大安區'].lift.v[20]], [50, 100]);
  const [code, bad] = await get('/api/v1/types?area=x'); assert.deepEqual([code, bad.error], [422, 'bad_area']);
});

test('fetch: reads far enough back for four quarters, and waits for the site', async () => {
  const asked = [], day = d => { const [y, m, n] = d.split('-'); return `${+y - 1911}年${+m}月${+n}日`; };
  const packs = { current: ['2026-12-11', '2026-12-20'], 20261211: ['2026-09-11', '2026-12-10'] };
  for (let y = 2024; y <= 2026; y++) for (let s = 1; s <= 4; s++) packs[`${y - 1911}S${s}`] = [s === 1 ? `${y - 1}-12-11` : `${y}-${String(s * 3 - 3).padStart(2, '0')}-11`, `${y}-${String(s * 3).padStart(2, '0')}-10`];
  const fetchImpl = async url => { if (url.includes('ajax_list')) return new Response("downloadLast('20261211')"); const k = /season=(\w+)/.exec(url)?.[1] || (url.includes('type=history') ? '20261211' : 'current'); asked.push(k); return new Response('PK' + k); };
  const unzip = (buf, names) => Object.fromEntries(names.map(n => [n, n.endsWith('xml') ? `登記日期 ${day(packs[buf.toString().slice(2)][0])}至 ${day(packs[buf.toString().slice(2)][1])}之買賣案件` : csv(n === 'a_lvr_land_a.csv' && buf.toString() === 'PK115S2' ? [row()] : [])]));
  const run = async listed => { asked.length = 0; const api = async () => ({ status: 200, body: { metrics: ['home_sales', ...listed].map(metric => ({ metric })) } });
    return (await runFetch({ api, fetchImpl, unzip, now: new Date('2026-12-22T06:00:00Z'), sources: ['lvr'], dryRun: true })).sources.lvr; };
  const on = await run(['home_type_sales']);
  // Prices rebuild 2026-03..08, so 2026Q1 and Q2 change; Q1 starts in April 2025.
  assert.deepEqual([...new Set(on.built.filter(b => b.metric === 'home_type_sales').map(b => b.period))], ['2026Q1', '2026Q2']); assert.ok(asked.includes('114S2')); assert.ok(!asked.includes('113S4'));
  assert.equal(Math.min(...on.built.filter(b => b.metric === 'home_sales').map(b => +b.period.replace('-', ''))), 202603);
  const off = await run([]); assert.ok(off.built.every(b => !METRICS[b.metric].period.test('2026Q2'))); assert.ok(!asked.includes('114S2'));
});
