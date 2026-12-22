import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch, transfers } from '../src/store.js';
import { CAUSES, NTPC_DISTRICTS } from '../src/registry.js';
import { runFetch, backoff } from '../tools/fetch-sources.mjs';
import { TAIPEI_YEARBOOK_READ } from '../tools/sources.mjs';
import { readXls } from '../tools/xls.mjs';
import { parseCityCsv, buildCityBatches, parseNtpcReport, parseNtpcOldReport, buildNtpcBatches, NTPC_REPORT, NTPC_REPORT_OLD, TAIPEI_CAUSES_READ, taipeiReadRows, parseTaipeiYearbookCauses, buildTaipeiBatch } from '../tools/transfers.mjs';

backoff.ms = 1;
const fx = n => readFileSync(new URL('fixtures/' + n, import.meta.url));
const csv = fx('moi-landreg-114.csv').toString('utf8'), xls = gunzipSync(fx('ntpc-report-202611.xls.gz')), book = fx('taipei-yearbook-113.txt').toString('utf8');
const at = '2026-12-22T00:00:00Z', file = { source_url: NTPC_REPORT('2026-11'), raw_sha256: 'a'.repeat(64), fetched_at: at };
const total = (v, k) => Object.values(v).reduce((a, x) => a + x[k], 0);
// 2015-2021 file: one row per cause and month, 29 numbers in the order of the site's own page (新莊 first, 永和 last).
const strings = [], cell = (c, t) => `<c r="${c}" t="s"><v>${strings.push(t) - 1}</v></c>`;
const oldRow = (r, name, ym, n) => `<row r="${r}">${cell('A' + r, name)}${cell('B' + r, ym)}${cell('C' + r, `series: [{ data: [${n.join(',')}], name: '建物棟數' }]`)}</row>`;
const n29 = k => Array.from({ length: 29 }, (_, i) => i + k), oldSheet = `<sheetData>${oldRow(1, '買賣', '10910', n29(100))}${oldRow(2, '拍賣', '10910', n29(0))}${oldRow(3, '繼承', '10910', n29(50))}</sheetData>`, oldStrings = `<sst>${strings.map(s => `<si><t>${s}</t></si>`).join('')}</sst>`;

test('city file: both cities, a dash is zero, causes add up to the total and months to the year', () => {
  const p = parseCityCsv(csv);
  assert.equal(p.size, 12);
  const y = (c, k) => [...p.values()].reduce((a, v) => a + v[c][k], 0);
  assert.deepEqual(CAUSES.map(k => y('新北市', k)), [47675, 484, 15528, 6799, 3349]);
  assert.deepEqual(CAUSES.map(k => y('台北市', k)), [23134, 379, 13450, 5729, 2620]);
  const row = csv.split('\n').find(l => /114年 3月\/ 新北市\/ 繼承/.test(l)), n = +row.split(',')[1];
  assert.throws(() => parseCityCsv(csv.replace(row, row.replace(`,${n},`, `,${n + 1},`))), /causes .* != total/);
  assert.throws(() => parseCityCsv(csv.replace(row, row.replace(`,${n},`, ',,'))), /blank/);
  assert.throws(() => parseCityCsv('<html>Request Rejected</html>'), /unexpected file/);
});

test('new taipei workbook: districts add up to the city sheet, wrong month refused', () => {
  assert.equal(readXls(xls).length > 29, true);
  const v = parseNtpcReport(xls, '2026-11');
  assert.deepEqual(CAUSES.map(k => total(v, k)), [3800, 60, 1386, 402, 258]); assert.equal(v['板橋區'].sale, 636);
  assert.throws(() => parseNtpcReport(xls, '2026-10'), /not 2026-10/);
  assert.throws(() => readXls(Buffer.from('<html>')));
  assert.deepEqual(buildNtpcBatches('2026-11', v, file).map(b => [b.metric, b.rows.length]), [['ntpc_transfer_causes', 145]]);
});

test('new taipei 2015-2021 file: no gifts, and 買賣 fills months without a PDF', () => {
  const v = parseNtpcOldReport(oldSheet, oldStrings).get('2020-10');
  assert.deepEqual(v['新莊區'], { sale: 100, auction: 0, inherit: 50 }); assert.equal(v['永和區'].sale, 128);
  const bs = buildNtpcBatches('2020-10', v, file);
  assert.deepEqual(bs.map(b => [b.metric, b.rows.length]), [['ntpc_transfer_causes', 87], ['building_transfers', 29]]);
  assert.throws(() => parseNtpcOldReport(oldSheet.replace('<row r="3">', '<row r="3"><c/>').replace(/<row r="3">.*<\/row>/, ''), oldStrings), /incomplete/);
});

test('taipei yearbook: every cause per district, text and read years', () => {
  const rows = parseTaipeiYearbookCauses(book, '2024'), t = k => rows.filter(r => r.segment === k).reduce((a, r) => a + r.value, 0);
  assert.deepEqual(CAUSES.map(t), [29930, 317, 12615, 5738, 2479]);
  assert.deepEqual(Object.keys(TAIPEI_CAUSES_READ), Object.keys(TAIPEI_YEARBOOK_READ));
  const r03 = taipeiReadRows('2003', TAIPEI_YEARBOOK_READ[2003].values);
  assert.deepEqual(CAUSES.map(k => r03.filter(r => r.segment === k).reduce((a, r) => a + r.value, 0)), [55311, 4077, 5485, 3576, 3664]);
});

test('import and read back: district years need twelve months, gifts before 2022 stay null', async () => {
  const db = openD1(); migrate(db);
  assert.equal((await transfers(db)).complete, false);
  const v = parseNtpcReport(xls, '2026-11'), old = parseNtpcOldReport(oldSheet, oldStrings).get('2020-10'), months = Array.from({ length: 23 }, (_, i) => `${2025 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`);
  const city = buildCityBatches(parseCityCsv(csv), { from: '2025-01', fetched_at: at }), base = { source_id: 'taipei-land', source_url: 'https://land.gov.taipei/', fetched_at: at };
  const oldYear = Array.from({ length: 12 }, (_, i) => `2021-${String(i + 1).padStart(2, '0')}`);
  const all = [...city, ...[...oldYear.map(p => [p, old]), ...months.filter(m => m !== '2025-06').map(p => [p, v])].map(([p, x]) => buildNtpcBatches(p, x, file)[0]), buildTaipeiBatch('2024', parseTaipeiYearbookCauses(book, '2024'), base)];
  for (const b of all) { const r = await importBatch(db, b); assert.equal(r.status, 'verified', JSON.stringify(r)); }
  assert.equal((await importBatch(db, { ...city[0], fetched_at: '2026-12-23T00:00:00Z' })).idempotent_replay, true);
  const r = await worker.fetch(new Request('https://h/api/v1/transfers'), { HOUSING_DB: db }); assert.equal(r.status, 200);
  const t = await r.json(), n = t.districts['新北市'];
  assert.equal(t.complete, true); assert.equal(t.periods.length, 12); assert.equal(t.cities['台北市'].inherit.reduce((a, b) => a + b, 0), 13450);
  assert.deepEqual(n.years, ['2021', '2022', '2023', '2024', '2025']);
  assert.deepEqual(n.values['新莊區'].sale, [1200, null, null, null, null]); assert.equal(n.values['新莊區'].gift[0], null); // 2025-06 is missing
  assert.deepEqual([n.recent.from, n.recent.to, n.recent.values['板橋區'].sale], ['2025-12', '2026-11', 636 * 12]);
  assert.deepEqual(t.districts['台北市'].years, ['2024']); assert.equal(t.districts['台北市'].values['大安區'].sale[0], 3206);
  // Refused: a district in the city metric, a gift row before 2022, a district total that does not add up.
  await assert.rejects(importBatch(db, { ...city[0], batch_id: 'x-1', rows: [{ area: '板橋區', segment: 'sale', value: 1 }] }), /area_out_of_scope/);
  const early = buildNtpcBatches('2020-10', old, file)[0]; await assert.rejects(importBatch(db, { ...early, batch_id: 'x-2', rows: [...early.rows, { area: '板橋區', segment: 'gift', value: 1 }] }));
});

test('fetch: rebuilds recent months, reports a missing workbook, and waits for the site to list the metrics', async () => {
  const now = new Date('2026-12-22T09:30:00Z'), ok = b => new Response(b, { headers: { 'last-modified': 'Thu, 10 Dec 2026 01:00:00 GMT' } });
  const web = async u => u.includes('c0510302') ? ok(csv) : u === NTPC_REPORT('2026-11') ? ok(xls) : u === NTPC_REPORT_OLD ? ok('zip') : new Response('', { status: 404 });
  let r = await runFetch({ fetchImpl: web, now, sources: ['landreg'], landreg: true, since: '2025-11', dryRun: true });
  assert.equal(r.sources.landreg.built.length, 2); assert.equal(r.sources.landreg.checks, 1); // 2026-01 is overdue
  r = await runFetch({ fetchImpl: web, now, sources: ['causes'], causes: true, since: '2026-10', dryRun: true });
  assert.equal(r.sources.causes.built.length, 1); assert.equal(r.sources.causes.checks, 1); assert.match(r.sources.causes.notes.join(), /2026-10 新北登記報表未公布/);
  r = await runFetch({ fetchImpl: web, unzip: () => ({ 'xl/worksheets/sheet1.xml': oldSheet, 'xl/sharedStrings.xml': oldStrings }), now, sources: ['causes'], causes: true, since: '2015-01', dryRun: true });
  assert.equal(r.sources.causes.built.length, 3);
  r = await runFetch({ fetchImpl: async () => new Response('', { status: 503 }), now, sources: ['causes', 'landreg'], causes: true, landreg: true, dryRun: true });
  assert.equal(r.sources.causes.built.length + r.sources.landreg.built.length, 0); assert.equal(r.sources.causes.checks, 2); assert.equal(r.sources.landreg.checks, 1);
  r = await runFetch({ fetchImpl: web, now, sources: ['causes', 'landreg'], dryRun: true });
  assert.match(r.sources.causes.notes[0], /略過/); assert.match(r.sources.landreg.notes[0], /略過/);
  assert.equal(NTPC_DISTRICTS.length, 29);
});
