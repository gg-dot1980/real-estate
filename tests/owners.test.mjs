// 非自住房屋持有人數 (extra_home_owners): parser on both PDF layouts, import, API, fetch pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openD1, migrate } from './d1-shim.mjs';
import { importBatch } from '../src/store.js';
import worker from '../src/worker.js';
import { OWNER_FILES, parseOwners, buildOwnersBatch } from '../tools/owners.mjs';
import { runFetch } from '../tools/fetch-sources.mjs';

const at = '2026-12-22T09:30:00Z';
// Real figures. 2024: numbers beside the Chinese name. 2020: beside the English name.
const y2024 = `           113年度非自住住家用房屋稅籍個人歸戶統計表(縣市歸戶)
     新北市             82,359     66,194    10,187    3,131    1,401    1,446
  New Taipei City
     臺北市             58,719     49,479     6,127    1,659      676      778
    Taipei City
     桃園市             43,000     36,000     4,500    1,300      600      600
`;
const y2020 = `       109年度非自住住家用房屋稅籍個人歸戶統計表(縣市歸戶)
       新北市
   New Taipei City      71,804    54,384    10,504    3,533   1,612   1,771
       臺北市
      Taipei City       56,604    46,748     6,363    1,829     767     897
      桃園市            36,412    29,311     4,323    1,428     616     734
`;

test('parse: both layouts, wrong year, national table and bad sums are refused', () => {
  assert.deepEqual(parseOwners(y2024, 2024), { 台北市: [49479, 6127, 1659, 676, 778], 新北市: [66194, 10187, 3131, 1401, 1446] });
  assert.deepEqual(parseOwners(y2020, 2020), { 台北市: [46748, 6363, 1829, 767, 897], 新北市: [54384, 10504, 3533, 1612, 1771] });
  assert.throws(() => parseOwners(y2024, 2023), /not the 2023 city table/);
  assert.throws(() => parseOwners(y2024.replace('(縣市歸戶)', ''), 2024), /city table/);
  assert.throws(() => parseOwners(y2024.replace('6,127', '6,128'), 2024), /台北市 groups do not add up/);
  assert.throws(() => parseOwners(y2024.replace('6,127', ''), 2024), /bad row for 台北市/);
});

test('import and API: owners come with the income data, and alone', async () => {
  const db = openD1(); migrate(db);
  for (const [y, t] of [['2020', y2020], ['2024', y2024]]) { const r = await importBatch(db, buildOwnersBatch(y, parseOwners(t, +y), { fetched_at: at })); assert.equal(r.status, 'verified', JSON.stringify(r)); }
  const d = await (await worker.fetch(new Request('https://h/api/v1/income'), { HOUSING_DB: db })).json();
  assert.equal(d.complete, true); assert.equal(d.survey, null); assert.deepEqual(d.owners.periods, ['2020', '2021', '2022', '2023', '2024']);
  assert.deepEqual(d.owners.values['新北市'].h5, [1771, null, null, null, 1446]); assert.equal(d.owners.source_url, OWNER_FILES[2024].page);
  const b = buildOwnersBatch('2024', parseOwners(y2024, 2024), { fetched_at: at });
  const bad = await importBatch(db, { ...b, batch_id: 'x-1', rows: b.rows.slice(1) }).catch(e => ({ status: e.message })); assert.notEqual(bad.status, 'verified'); // a missing group
});

test('fetch: only the years the site lacks, a failed file is reported, off until the site lists the metric', async () => {
  const web = async u => { const y = Object.keys(OWNER_FILES).find(k => OWNER_FILES[k].pdf === u); return new Response(y === '2024' ? y2024 : y === '2020' ? y2020 : null, { status: y === '2024' || y === '2020' ? 200 : 404 }); };
  const run = o => runFetch({ fetchImpl: web, pdfToText: b => b.toString('utf8'), now: new Date(at), sources: ['owners'], dryRun: true, ...o });
  let r = (await run({ owners: true })).sources.owners; assert.equal(r.built.length, 2); assert.equal(r.checks, 3);
  r = (await run({ owners: true, since: '2024-01' })).sources.owners; assert.deepEqual(r.built.map(b => b.period), ['2024']); assert.equal(r.checks, 0);
  const api = async () => ({ status: 200, body: { metrics: [{ metric: 'extra_home_owners', actual_period: '2024' }] } });
  r = (await run({ api })).sources.owners; assert.deepEqual([r.built.length, r.checks], [0, 0]); assert.match(r.notes[0], /沒有新的年度/);
  assert.match((await run({})).sources.owners.notes[0], /略過/);
});
