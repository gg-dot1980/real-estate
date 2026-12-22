import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { CITY_LAND_URL, TAIPEI_LAND_URL, NTPC_LAND_URL, NTPC_LAND_CHANGE_URL, TAIPEI_LAND_DATASET, parseCityLandCsv, parseTaipeiLandHtml, parseNtpcLandChange, parseNtpcLand, parseTaipeiLand, parseTaipeiLandList, buildLandChange, buildNtpcLandAvg, buildTaipeiLandAvg, assertNoLandJump } from '../tools/land.mjs';
import { runFetch } from '../tools/fetch-sources.mjs';
import { importBatch } from '../src/store.js';
import worker from '../src/worker.js';
import { openD1, migrate } from './d1-shim.mjs';

const file = n => readFileSync(new URL('./fixtures/' + n, import.meta.url)), at = '2026-12-22T00:00:00Z';
const xls = gunzipSync(file('ntpc-land-115.xls.gz')), html = { value: file('taipei-land-value.html').toString(), price: file('taipei-land-price.html').toString() }, change = file('ntpc-land-change.csv').toString();
const head = 'Year,Nationwide_AnnualGrowthRate,New_Taipei_AnnualGrowthRate,Taipei_AnnualGrowthRate', city = { value: `\uFEFF${head}\r\n2025,4.88,5.99,5.24\r\n2026,1.9,4.76,-0.31\r\n`, price: `${head}\n2024,5.78,10.44,4.02\n2026,5.24,10.05,3.9\n` };
const meta = { source_url: 'https://i.land.ntpc.gov.tw/x', raw_sha256: 'a'.repeat(64), fetched_at: at };

test('changes: city CSV, Taipei page and New Taipei CSV give the same city figures', () => {
  const c = parseCityLandCsv(city.value), t = parseTaipeiLandHtml(html.value), p = parseTaipeiLandHtml(html.price), n = parseNtpcLandChange(change);
  assert.deepEqual([...t.keys()], ['2022', '2023', '2024', '2025', '2026']); assert.deepEqual([...p.keys()], ['2020', '2022', '2024', '2026']); // blank future years are left out
  assert.equal(t.get('2026')['台北市'], c.get('2026')['台北市']); assert.equal(n.value.get('2026')['新北市'], c.get('2026')['新北市']);
  assert.deepEqual([t.get('2026')['南港區'], p.get('2026')['中正區'], n.value.get('2016')['烏來區']], [.39, 3.55, -5.24]);
  assert.deepEqual([...n.price.keys()], ['2016', '2026']); // 2017 未調整
  // The 2025 現值 column is published against the wrong districts; a corrected file is left alone.
  assert.deepEqual(['泰山區', '石碇區', '土城區', '板橋區'].map(a => n.value.get('2025')[a]), [18.12, .96, 9.73, 5.6]);
  assert.equal(parseNtpcLandChange(change.replace('114,泰山區,3.73', '114,泰山區,18.12')).value.get('2025')['石碇區'], 18.12);
  assert.throws(() => parseNtpcLandChange(change.replace('114,石碇區,18.12', '114,石碇區,1')), /unknown order/);
  assert.throws(() => parseCityLandCsv(city.value.replace('4.76', '')), /not a number/);
  assert.throws(() => parseNtpcLandChange(change.replace('115,貢寮區', '115,板橋區')), /twice/);
  assert.throws(() => parseTaipeiLandHtml(html.value.replace('南港區', '某區')), /12\/13/);
  const bad = new Map([['2026', { ...t.get('2026'), 台北市: 9 }]]);
  assert.throws(() => buildLandChange('taipei_land_change', 'taipei-land', { value: bad }, { source_url: 'https://land.gov.taipei/', fetched_at: at, org: 'x', city: '台北市' }), /outside districts/);
});

test('averages: totals are checked, unit is NT$ per m2, and the known bad figure is left out', () => {
  const n = parseNtpcLand(xls, '2026'), b = buildNtpcLandAvg('2026', n, meta), v = (x, a, s) => x.rows.find(r => r.area === a && r.segment === s)?.value;
  assert.equal(n['新北市'].all.value, 23149495999); assert.deepEqual([v(b, '板橋區', 'all'), v(b, '板橋區', 'urban')], [173728, 193422]); assert.equal(b.rows.length, 60);
  assert.throws(() => parseNtpcLand(xls, '2025'), /not for 114年/);
  const y23 = buildNtpcLandAvg('2023', n, meta); assert.equal(y23.expect.areas, 28); assert.equal(v(y23, '鶯歌區', 'all'), undefined); assert.equal(v(y23, '新北市', 'all'), undefined);
  const t25 = parseTaipeiLand(file('taipei-land-114.csv'), '2025'), t26 = parseTaipeiLand(file('taipei-land-115.csv'), '2026'); // Big5, then UTF-8
  assert.deepEqual([t25['台北市'].value, t26['台北市'].value], [34044689230, 33932714119]);
  assertNoLandJump(t25, t26, '2026');
  assert.throws(() => assertNoLandJump(t25, { ...t26, 南港區: { value: t26['南港區'].value * 3, area: t26['南港區'].area } }, '2026'), /南港區 average is/);
  assert.throws(() => parseTaipeiLand(Buffer.from(file('taipei-land-115.csv').toString().replace('2709375127', '2809375127')), '2026'), /加總/);
});

const list = JSON.stringify({ result: { distribution: [['114', 'a'], ['115', 'b']].map(([y, f]) => ({ resourceDescription: ` 本市${y}年各行政區已辦竣所有權登記之土地筆數、面積及公告土地現值總額統計`, resourceDownloadUrl: 'https://data.taipei/' + f })) } });
const pages = new Map([[CITY_LAND_URL.value, city.value], [CITY_LAND_URL.price, city.price], [TAIPEI_LAND_URL.value[0], html.value], [TAIPEI_LAND_URL.price[0], html.price], [NTPC_LAND_CHANGE_URL, change], [NTPC_LAND_URL('2026'), xls], [TAIPEI_LAND_DATASET, list], ['https://data.taipei/a', file('taipei-land-114.csv')], ['https://data.taipei/b', file('taipei-land-115.csv')]]);
const web = async u => pages.has(u) ? new Response(pages.get(u)) : new Response('', { status: 404 });
const sources = ['landcity', 'landtaipei', 'landntpc', 'landavgtaipei', 'landavgntpc'];

test('fetch, import and read back by year; 公告地價 is null between announcements', async () => {
  const now = new Date('2026-12-22T09:30:00Z'), r = await runFetch({ fetchImpl: web, now, sources, land: true, dryRun: true }), db = openD1(); migrate(db);
  assert.deepEqual(sources.map(s => [r.sources[s].built.length, r.sources[s].checks]), [[2, 0], [2, 0], [2, 0], [2, 0], [1, 0]], JSON.stringify(sources.map(s => r.sources[s].notes)));
  for (const s of sources) for (const b of r.sources[s].built) { const x = await importBatch(db, b); assert.equal(x.status, 'verified', JSON.stringify(x)); }
  const d = await (await worker.fetch(new Request('https://h/api/v1/land'), { HOUSING_DB: db })).json(), S = d.series;
  assert.equal(d.complete, true); assert.deepEqual(S.city_land_change.periods, ['2025', '2026']); assert.deepEqual(S.city_land_change.values['台北市'], { value: [5.24, -.31], price: [null, 3.9] });
  assert.equal(S.taipei_land_avg.values['台北市'].urban[1], 130102); assert.equal(S.ntpc_land_change.values['板橋區'].value.length, 2);
  assert.match(JSON.stringify(parseTaipeiLandList(list).get('2026')), /data\.taipei\/b/);
});

test('fetch: next year is reported missing once due, a dead source is recorded, and old sites are skipped', async () => {
  let r = await runFetch({ fetchImpl: web, now: new Date('2027-03-02T09:30:00Z'), sources, land: true, dryRun: true });
  assert.deepEqual(sources.map(s => r.sources[s].checks), [1, 1, 1, 1, 1]);
  r = await runFetch({ fetchImpl: async () => new Response('', { status: 404 }), now: new Date('2026-12-22T09:30:00Z'), sources, land: true, dryRun: true });
  assert.deepEqual(sources.map(s => [r.sources[s].built.length, r.sources[s].checks]), sources.map(() => [0, 1]));
  r = await runFetch({ fetchImpl: web, now: new Date('2026-12-22T09:30:00Z'), sources, dryRun: true });
  for (const s of sources) assert.match(r.sources[s].notes[0], /略過/);
});
