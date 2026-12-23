import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch } from '../src/store.js';
import { runFetch } from '../tools/fetch-sources.mjs';
import { parseRentCsv, parseRentRange, lastFullQuarter, nextQuarter, quarterOf, buildRentBatches, buildRent4Batches, socialEstimate } from '../tools/lvr.mjs';

const HEAD = '鄉鎮市區,交易標的,租賃年月日,租賃筆棟數,建物型態,主要用途,建物總面積平方公尺,建物現況格局-房,建築完成年月,總額元,備註,編號,出租型態,租賃住宅服務';
let serial = 0;
// Default: 33.05785 m² = 10 坪, 15,000 元 → 1,500 元/坪.
const row = (o = {}) => { const d = { area: '大安區', what: '租賃房屋', signed: '1150505', n: '土地0建物1車位0', type: '公寓(5樓含以下無電梯)', use: '住家用', m2: '33.05785', rooms: '2', built: '0750101', rent: '15000', note: '', id: 'R' + ++serial, mode: '整棟(戶)出租', svc: '', ...o };
  return [d.area, d.what, d.signed, d.n, d.type, d.use, d.m2, d.rooms, d.built, d.rent, d.note, d.id, d.mode, d.svc].join(','); };
const csv = rows => '\uFEFF' + [HEAD, 'english header', ...rows].join('\r\n') + '\r\n';
const lease = (rows, pub) => parseRentCsv(csv(rows), 'a_lvr_land_c.csv', pub);
const many = (n, o) => Array.from({ length: n }, () => row(o));
const sold = (n, unit, ym = '2026-05', area = '大安區') => Array.from({ length: n }, () => ({ id: 'S' + ++serial, city: '台北市', area, ym, segment: 'existing', unit, total: 1 }));
const opts = { from: '2026Q2', to: '2026Q3', yieldTo: '2026Q2', fetched_at: '2026-12-22T06:00:00Z' };

test('only whole homes count; rooms, offices and special relations do not', () => {
  assert.deepEqual(lease([{ mode: '分租套房' }, { mode: '獨立套房' }, { mode: '' }, { type: '辦公商業大樓' }, { use: '商業用' }, { what: '車位' }, { what: '土地' }, { note: '親友、員工、共有人或其他特殊關係間之交易；' }].map(row)), []);
  assert.throws(() => lease([row({ area: '不存在區' })]), /unknown district/);
  assert.equal(parseRentCsv('鄉鎮市區,交易標的\nx\n', 'a_lvr_land_c.csv'), null); // layout before 2023-08
});

test('social housing and subleases are kept apart from the open market', () => {
  const s = lease([{}, { svc: '一般代管' }, { svc: '社會住宅代管' }, { svc: '社會住宅包租轉租' }, { note: '此為新北市社會住宅包租代管計畫之物件' }, { svc: '一般包租' }, { svc: '一般轉租' }].map(row)).map(d => d.segment);
  assert.deepEqual(s, ['market', 'market', 'social', 'social', 'social', 'sublet', 'sublet']);
});

test('rent per ping: no parking, no partial area, no several buildings, no typos', () => {
  const r = lease([{}, { what: '租賃房屋+車位', n: '土地0建物1車位1' }, { note: '面積9坪；且未計入共有部分面積' }, { n: '土地0建物2車位0' }, { rent: '150' }].map(row));
  assert.ok(Math.abs(r[0].unit - 1500) < 1e-6); assert.deepEqual(r.slice(1).map(d => d.unit), [null, null, null, null]);
  assert.deepEqual(r.map(d => d.total), [15000, 15000, null, null, null]);
});

test('quarters: only fully covered ones are published', () => {
  assert.deepEqual(['2026-08', '2026-09', '2026-10', '2026-01'].map(lastFullQuarter), ['2026Q2', '2026Q3', '2026Q3', '2025Q4']);
  assert.equal(nextQuarter('2025Q4'), '2026Q1'); assert.equal(quarterOf('2026-10'), '2026Q4');
  assert.deepEqual(parseRentRange('登記日期 115年6月11日至 115年9月10日之買賣案件，及訂約日期 115年5月11日至 115年8月10日之租賃案件，及交易日期115年5月11日至 115年8月10日之預售屋案件'), { from: '2026-05-11', to: '2026-08-10' });
  assert.deepEqual(parseRentRange('買賣案件，申報日期自 112年8月11 至 112年11月10日之租賃案件'), { from: '2023-08-11', to: '2023-11-10' });
});

test('batches import; yield needs 10 leases and 10 sales and stops at the last registered quarter', async () => {
  const db = openD1(); migrate(db);
  const get = async () => (await worker.fetch(new Request('https://h.test/api/v1/rents'), { HOUSING_DB: db, RE_APP_VERSION: 'test' })).json();
  assert.equal((await get()).complete, false);
  const leases = [...lease(many(10)), ...lease(many(4, { svc: '社會住宅代管', rent: '9000' })), ...lease(many(9, { area: '中正區' })), ...lease(many(12, { signed: '1150805', rent: '18000' }))];
  const deals = [...sold(12, 90), ...sold(12, 80, '2026-05', '中正區'), ...sold(12, 90, '2026-08')];
  const batches = buildRentBatches(leases, deals, opts);
  for (const b of batches) { const r = await importBatch(db, b); assert.equal(r.status, 'verified', JSON.stringify(r.problems)); }
  const p = await get(), a = p.areas['大安區'];
  assert.deepEqual(p.periods, ['2026Q2', '2026Q3']);
  assert.deepEqual([a.r, a.rn, a.social, a.y, a.yn, a.p], [[1500, 1800], [10, 12], [4, 0], [2, null], [10, null], [90, null]]); // 1,500 × 12 ÷ 90 萬 = 2%
  assert.deepEqual([p.areas['中正區'].r[0], p.areas['中正區'].rn[0], p.areas['中正區'].y[0]], [1500, 9, null]);
  assert.deepEqual([p.areas['台北市'].market, p.areas['台北市'].social, p.areas['新北市'].market], [[19, 12], [4, 0], [0, 0]]);
  assert.equal(p.areas['平溪區'].r[0], null);
  assert.equal((await importBatch(db, buildRentBatches(leases, deals, opts)[0])).idempotent_replay, true);
  // The same 編號 in a newer package replaces the older one.
  const twice = [...lease([row({ id: 'X' })], '2026-09-10'), ...lease([row({ id: 'X', area: '中正區' })], '2026-10-10')];
  assert.deepEqual(buildRentBatches(twice, [], opts)[0].rows.filter(r => r.value).map(r => r.area), ['中正區']);
});

test('four quarters: medians come from the leases of the whole window, not from the quarters', async () => {
  const at = (n, signed, rent, o = {}) => lease(many(n, { signed, rent: String(rent), ...o }));
  // 2025Q3 is outside the window of 2026Q3; 2025Q4 to 2026Q3 are inside.
  const leases = [...at(50, '1140905', 99000), ...at(2, '1141005', 10000), ...at(3, '1150205', 12000), ...at(4, '1150505', 14000), ...at(3, '1150805', 20000)];
  const deals = [...sold(12, 84, '2025-11'), ...sold(40, 20, '2025-09')];
  const run = o => buildRent4Batches(leases, deals, { from: '2026Q3', to: '2026Q3', yieldTo: '2026Q3', fetched_at: opts.fetched_at, ...o }), got = Object.fromEntries(run().map(b => [b.metric, b.rows.find(r => r.area === '大安區')]));
  assert.deepEqual([got.home_rent4_unit.value, got.home_rent4_unit.sample, got.home_rent4_yield.value, got.home_rent4_yield.sample, got.home_rent4_yield_price.value], [1400, 12, 2, 12, 84]); // no single quarter has 10 leases
  assert.equal(run({ yieldTo: '2026Q2' }).some(b => b.metric.includes('yield')), false);
  const db = openD1(); migrate(db);
  const get = async () => (await worker.fetch(new Request('https://h.test/api/v1/rents'), { HOUSING_DB: db })).json(), put = async l => { for (const b of l) { const r = await importBatch(db, b); assert.equal(r.status, 'verified', JSON.stringify(r.problems)); } };
  await put(buildRentBatches(leases, deals, { ...opts, from: '2025Q3', yieldTo: '2025Q4' })); const before = await get(); assert.equal(before.year, null);
  await put(run()); const p = await get(), a = p.year.areas['大安區'];
  assert.deepEqual([p.year.periods, a.r, a.rn, a.y, a.yn, a.p, a.s], [['2026Q3'], [1400], [12], [2], [12], [84], [null]]);
  assert.deepEqual([p.periods, p.areas], [before.periods, before.areas]); // the quarterly figures stay as they were
});

test('social estimate: discount undone, then weighted to the market mix; never where the sample is small', () => {
  const mk = (n, o) => parseRentCsv(csv(many(n, { area: '板橋區', ...o })), 'f_lvr_land_c.csv');
  const agency = { svc: '社會住宅代管', rent: '9000' }, sublease = { svc: '社會住宅包租轉租', rent: '8000' }; // both 1,000 元/坪 at the market
  assert.equal(Math.round(socialEstimate(mk(10), [...mk(20, agency), ...mk(20, sublease)])), 1000);
  assert.equal(socialEstimate(mk(9), mk(40, agency)), null); assert.equal(socialEstimate(mk(10), mk(29, agency)), null);
  // Most social homes are old and cheap, most market homes new and dear: the estimate follows the market mix.
  const old = { ...agency }, fresh = { ...agency, built: '1100101', rent: '18000' };
  assert.equal(Math.round(socialEstimate([...mk(2), ...mk(18, { built: '1100101' })], [...mk(60, old), ...mk(10, fresh)])), 2000);
  assert.equal(socialEstimate(mk(10, { type: '住宅大樓(11層含以上有電梯)' }), mk(40, agency)), null); // nothing comparable
  const b = buildRent4Batches([...mk(10), ...mk(40, agency), ...lease(many(10)), ...lease(many(40, agency))], [], { from: '2026Q2', to: '2026Q2', yieldTo: '2026Q1', fetched_at: opts.fetched_at });
  assert.deepEqual(b.find(x => x.metric === 'home_rent4_social').rows, [{ area: '板橋區', segment: 'all', value: 1000, sample: 40 }]); // New Taipei only
  assert.deepEqual(b.find(x => x.metric === 'home_rent4_unit').rows.find(r => r.area === '板橋區'), { area: '板橋區', segment: 'all', value: 1500, sample: 10 }); // and never mixed in
});

test('fetch pass: a rent gap is recorded as a check and the prices still come through', async () => {
  const S = '鄉鎮市區,交易標的,交易年月日,交易筆棟數,建物型態,主要用途,建築完成年月,建物移轉總面積平方公尺,建物現況格局-房,總價元,車位移轉總面積平方公尺,車位總價元,備註,編號,解約情形\nx\n';
  const range = (a, b, c, d) => `登記日期 ${a}至 ${b}之買賣案件，及訂約日期 ${c}至 ${d}之租賃案件`;
  const packs = { 'season=115S2': ['115年3月11日', '115年6月10日', '115年2月11日', '115年5月10日'], 'season=115S3': ['115年6月11日', '115年9月10日', '115年5月11日', '115年8月10日'], 'fileName=20261211': ['115年9月11日', '115年11月30日', '115年8月11日', '115年10月31日'], 'Download?type=zip': ['115年12月1日', '115年12月10日', '115年11月1日', '115年11月10日'] };
  const fetchImpl = async url => url.includes('ajax_list') ? new Response("downloadLast('20261211')") : new Response('PK' + Object.keys(packs).find(k => url.includes(k)));
  let gap = false;
  const unzip = (buf, names) => { const k = buf.toString().slice(2), r = [...packs[k]]; if (gap && k.includes('20261211')) r[2] = '115年8月21日';
    return Object.fromEntries(names.map(n => [n, n.endsWith('xml') ? range(...r) : /_c\.csv$/.test(n) ? csv(n[0] === 'a' && k.includes('S3') ? [row({ signed: '1150705' })] : []) : S])); };
  const run = async rent => (await runFetch({ fetchImpl, unzip, now: new Date('2026-12-22T06:00:00Z'), sources: ['lvr'], dryRun: true, lvr: true, rent, since: '2026-04' })).sources.lvr;
  const ok = await run(true); assert.equal(ok.checks, 0); assert.match(ok.notes[1], /租金產出 2026Q2 至 2026Q3，投報率至 2026Q2/);
  assert.equal(ok.built.find(b => b.metric === 'home_rentals' && b.period === '2026Q3').expect.total, 1);
  gap = true;
  const bad = await run(true); assert.equal(bad.checks, 5); assert.match(bad.notes[1], /租金失敗.*not contiguous/); assert.ok(bad.built.some(b => b.metric === 'home_sales'));
  assert.equal((await run(false)).built.some(b => b.metric.startsWith('home_ren')), false);
});

test('fetch pass: four-quarter rents read nine months further back, and only when the site lists them', async () => {
  const S = '鄉鎮市區,交易標的,交易年月日,交易筆棟數,建物型態,主要用途,建築完成年月,建物移轉總面積平方公尺,建物現況格局-房,總價元,車位移轉總面積平方公尺,車位總價元,備註,編號,解約情形\nx\n', asked = [];
  const roc = d => `${+d.slice(0, 4) - 1911}年${+d.slice(5, 7)}月${+d.slice(8)}日`, back = d => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 2, +d.slice(8))).toISOString().slice(0, 10);
  const season = s => { const y = 1911 + +s.slice(0, 3), q = +s[4]; return [q === 1 ? `${y - 1}-12-11` : `${y}-${String(q * 3 - 3).padStart(2, '0')}-11`, `${y}-${String(q * 3).padStart(2, '0')}-10`]; };
  const span = u => { const s = /season=(\d+S\d)/.exec(u)?.[1]; return s ? season(s) : u.includes('fileName=20261211') ? ['2026-09-11', '2026-11-30'] : ['2026-12-01', '2026-12-10']; };
  const fetchImpl = async url => { asked.push(url); return url.includes('ajax_list') ? new Response("downloadLast('20261211')") : new Response('PK' + url); };
  const unzip = (buf, names) => { const [a, b] = span(buf.toString()), last = b === '2026-11-30' ? '2026-10-31' : back(b);
    const text = `登記日期 ${roc(a)}至 ${roc(b)}之買賣案件，及訂約日期 ${roc(b === '2026-12-10' ? '2026-11-01' : back(a))}至 ${roc(last)}之租賃案件`;
    return Object.fromEntries(names.map(n => [n, n.endsWith('xml') ? text : /_c\.csv$/.test(n) ? csv(n[0] === 'a' && a === '2025-09-11' ? [row({ signed: '1141005' })] : []) : S])); };
  const run = async rent4 => { asked.length = 0; return (await runFetch({ fetchImpl, unzip, now: new Date('2026-12-22T06:00:00Z'), sources: ['lvr'], dryRun: true, lvr: true, rent: true, rent4, types: false, since: '2026-07' })).sources.lvr; };
  const on = await run(true); assert.equal(on.checks, 0, on.notes.join()); assert.ok(asked.some(u => u.includes('season=114S4')));
  assert.deepEqual(on.built.filter(b => b.metric.startsWith('home_rent4')).map(b => [b.metric, b.period]), [['home_rent4_unit', '2026Q3'], ['home_rent4_total', '2026Q3']]);
  const off = await run(false); assert.equal(asked.some(u => u.includes('season=114S4')), false); assert.equal(off.built.some(b => b.metric.startsWith('home_rent4')), false);
});
