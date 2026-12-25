import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch } from '../src/store.js';
import { rentKindProblem } from '../src/rentkinds.js';
import { runFetch } from '../tools/fetch-sources.mjs';
import { parseRentKinds, buildRentKindBatch } from '../tools/rentkinds.mjs';

const HEAD = '鄉鎮市區,交易標的,租賃年月日,租賃筆棟數,建物型態,主要用途,建物總面積平方公尺,建物現況格局-房,建築完成年月,總額元,備註,編號,出租型態,租賃住宅服務', WHOLE = '整棟(戶)出租';
let serial = 0;
const row = (o = {}) => { const d = { area: '大安區', what: '租賃房屋', signed: '1150505', n: '土地0建物1車位0', type: '公寓(5樓含以下無電梯)', use: '住家用', m2: '66.1157', rooms: '2', rent: '20000', note: '', id: 'K' + ++serial, mode: WHOLE, svc: '', ...o };
  return [d.area, d.what, d.signed, d.n, d.type, d.use, d.m2, d.rooms, '0750101', d.rent, d.note, d.id, d.mode, d.svc].join(','); };
const csv = rows => [HEAD, 'english', ...rows].join('\r\n') + '\r\n', parse = (rows, f = 'a_lvr_land_c.csv', pub) => parseRentKinds(csv(rows.map(row)), f, pub);
const real = () => JSON.parse(readFileSync(new URL('./fixtures/rent-kinds-2026q3.json', import.meta.url), 'utf8')), At = { period: '2026Q3', fetched_at: '2026-12-24T09:00:00Z' };

test('kinds: rooms and suites by lease type, whole homes by rooms', () => {
  assert.deepEqual(parse([{ mode: '分租雅房', rooms: '5' }, { mode: '分租套房', rooms: '5' }, { mode: '獨立套房', rooms: '0' }, ...['1', '2', '3', '4', '7'].map(rooms => ({ rooms }))]).map(d => d.kind), ['room', 'suite', 'one', 'one', 'two', 'three', 'four', 'four']);
  assert.deepEqual(parse([{ rooms: '0' }, { mode: '分層出租' }, { mode: '' }, { use: '商業用' }, { n: '土地0建物2車位0' }, { rent: '500' }, { note: '親友、員工、共有人或其他特殊關係間之交易；' }]), []);
  assert.equal(parseRentKinds('鄉鎮市區,交易標的\nx\n', 'a_lvr_land_c.csv'), null); assert.throws(() => parse([{ area: '不存在區' }]), /unknown district/);
});

test('subleases count for rooms and suites only; social housing and leases to operators never', () => {
  const kinds = ['分租雅房', '分租套房', '獨立套房', WHOLE], got = svc => parse(kinds.map(mode => ({ mode, svc }))).map(d => d.kind);
  assert.deepEqual(got('一般轉租'), ['room', 'suite']); assert.deepEqual(got('一般代管'), ['room', 'suite', 'one', 'two']);
  for (const svc of ['一般包租', '社會住宅代管', '社會住宅包租轉租']) assert.deepEqual(got(svc), []);
  assert.deepEqual(parse([{ note: '此為新北市社會住宅包租代管計畫之物件' }]), []);
  assert.deepEqual(parse([{}, { what: '租賃房屋+車位' }, { mode: '分租套房' }]).map(d => d.ping && Math.round(d.ping)), [20, null, null]); // size only where it is the home's own
});

test('batch: last four quarters, newest package wins, few leases keep only their count, and the API serves the newest', async () => {
  const many = (n, o) => Array.from({ length: n }, (_, i) => ({ rent: String(10000 + i * 1000), ...o }));
  const l = [...parse(many(11)), ...parse(many(9, { area: '中正區' })), ...parse(many(20, { signed: '1140905' })), ...parse([{ id: 'X', rent: '99000' }], undefined, '2026-09-10'), ...parse([{ id: 'X', area: '中正區', rooms: '3' }], undefined, '2026-10-10')], b = buildRentKindBatch(l, At);
  assert.deepEqual([b.doc.from, b.doc.to], ['2025-10', '2026-09']); assert.deepEqual(b.doc.areas['大安區'], { two: [11, 12500, 15000, 17500, 20] }); assert.deepEqual(b.doc.areas['中正區'], { two: [9], three: [1] });
  assert.equal(b.rows.find(r => r.area === '台北市' && r.segment === 'two').value, 20); assert.throws(() => buildRentKindBatch([], At), /no leases/);
  const db = openD1(); migrate(db); const get = async () => (await worker.fetch(new Request('https://h.test/api/v1/rents'), { HOUSING_DB: db })).json();
  assert.equal((await importBatch(db, b)).status, 'verified'); assert.equal((await get()).complete, false); // the page needs the quarterly rents first
  const r = await importBatch(db, real()); assert.equal(r.status, 'verified', JSON.stringify(r.problems)); assert.equal((await importBatch(db, real())).idempotent_replay, true);
  const { buildRentBatches, parseRentCsv } = await import('../tools/lvr.mjs');
  for (const x of buildRentBatches(parseRentCsv(csv([row()]), 'a_lvr_land_c.csv'), [], { from: '2026Q2', to: '2026Q2', yieldTo: '2026Q1', fetched_at: At.fetched_at })) await importBatch(db, x);
  const k = (await get()).kinds; assert.equal(k.period, '2026Q3'); assert.deepEqual(k.areas['大安區'].one, [130, 24600, 30649, 40000, 13]);
});

test('a doc that does not match its counts or holds anything unknown is refused', () => {
  const bad = f => { const b = real(); f(b); return rentKindProblem(b.doc, b.rows, b.period); }; assert.equal(bad(() => {}), null);
  for (const [f, why] of [[b => { b.doc.extra = 1; }, /shape/], [b => { b.doc.to = '2026-08'; }, /months/], [b => { b.doc.areas['<b>'] = {}; }, /area/], [b => { b.doc.areas['大安區'].villa = [1]; }, /area/], [b => { b.doc.areas['大安區'].one[2] = '<i>'; }, /area/], [b => { b.doc.areas['大安區'].one[1] = 1e6; }, /area/], [b => { b.doc.areas['大安區'].one[0]++; }, /count/]]) assert.match(bad(f), why);
});

test('fetch: built only when the site lists the metric, and a failure is a check on it', async () => {
  const S = '鄉鎮市區,交易標的,交易年月日,交易筆棟數,建物型態,主要用途,建築完成年月,建物移轉總面積平方公尺,建物現況格局-房,總價元,車位移轉總面積平方公尺,車位總價元,備註,編號,解約情形\nx\n';
  const fetchImpl = async url => url.includes('ajax_list') ? new Response("downloadLast('20261211')") : new Response('PK' + url);
  const unzip = (buf, names) => { const now = !buf.toString().includes('20261211'); return Object.fromEntries(names.map(n => [n, n.endsWith('xml') ? (now ? '登記日期 115年12月1日至 115年12月10日之買賣案件，及訂約日期 115年11月1日至 115年11月10日之租賃案件' : '登記日期 113年1月1日至 115年11月30日之買賣案件，及訂約日期 113年1月1日至 115年10月31日之租賃案件') : /_c\.csv$/.test(n) ? csv(!now && n[0] === 'a' ? [row()] : []) : S])); };
  const run = async rentKinds => (await runFetch({ fetchImpl, unzip, now: new Date('2026-12-24T06:00:00Z'), sources: ['lvr'], dryRun: true, lvr: true, rent: true, rent4: false, types: false, layouts: false, rentKinds })).sources.lvr;
  const on = (await run(true)); assert.equal(on.checks, 0, on.notes.join()); assert.deepEqual(on.built.filter(b => b.metric === 'home_rent_kinds').map(b => [b.period, b.expect.total]), [['2026Q3', 1]]);
  assert.equal((await run(false)).built.some(b => b.metric === 'home_rent_kinds'), false);
});

test('subsidy: grade, highest multiplier, income and rent limits of the 2026-10-06 tables', () => {
  const { sub, reach } = vm.runInNewContext(readFileSync(new URL('../web/app/renthomes.js', import.meta.url), 'utf8') + '\n({ sub: subsidyFor, reach: subsidyReach })'), most = o => sub({ city: '台北市', people: 1, who: 'old', ...o }).most;
  assert.deepEqual([most({ who: 'young' }), most(), most({ weak: 'social' }), most({ who: 'young', weak: 'social' }), most({ weak: 'low' })], [3600, 5000, 6000, 6000, 7000]); // a disadvantaged young single is grade 2
  assert.deepEqual([['wed'], ['wedOld'], ['none']].map(([who]) => most({ people: 2, who })), [7500, 6500, 5000]);
  assert.deepEqual([1, 2, 3, 4].map(kids => most({ people: kids + 1, who: 'kids', kids })), [7000, 8000, 9000, 10000]); assert.deepEqual([1, 2, 3, 4].map(kids => most({ people: kids + 1, who: 'baby', kids })), [10000, 12500, 15000, 17500]);
  assert.deepEqual([most({ people: 2, who: 'none', weak: 'low' }), most({ people: 2, who: 'none', weak: 'mid' }), most({ people: 3, who: 'none', weak: 'mid' })], [11200, 7000, 11200]);
  assert.deepEqual(['板橋區', '烏來區'].map(area => most({ city: '新北市', area, who: 'young' })), [2880, 2400]);
  assert.deepEqual([sub({ city: '新北市', people: 1, who: 'young' }).income, sub({ city: '新北市', people: 2, who: 'wed' }).income], [53250, 62125]);
  const s = { most: 3600, rent: 55000 }; assert.deepEqual([20000, 53000, 60000].map(v => reach(v, s)), [23600, 55000, 60000]);
});
