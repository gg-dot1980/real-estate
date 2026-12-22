import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch, priceIndex } from '../src/store.js';
import { runFetch, backoff } from '../tools/fetch-sources.mjs';
import { parseTaipeiCost, parseNtpcCost, parseNationalCost, findCostFile, COST_API } from '../tools/costs.mjs';

backoff.ms = 1;
const fx = n => { const b = readFileSync(new URL('fixtures/' + n, import.meta.url)); return (n.endsWith('.gz') ? gunzipSync(b) : b).toString('utf8'); };
const total = fx('taipei-cost-total.csv'), classes = fx('taipei-cost-class.csv.gz'), ntpc = fx('ntpc-cost.csv'), national = fx('national-cost.xml.gz');

test('taipei: total from 1981, classes from 2003, and the two files must agree', () => {
  const v = parseTaipeiCost(total, classes);
  assert.equal(v.size, 551); assert.deepEqual(v.get('1981-01'), { 總指數: 33.02 });
  assert.deepEqual([Object.keys(v.get('2003-01')).length, v.get('2026-11')['總指數'], v.get('2026-11')['工資類'], v.get('2003-01')['油漆塗裝類']], [15, 118.04, 114.58, 76.73]);
  assert.throws(() => parseTaipeiCost(total.replace('"115年 11月",118.04', '"115年 11月",181.04'), classes), /yearly growth/);
  assert.throws(() => parseTaipeiCost(total.replace(/^"115年 11月".*\r?\n?/m, ''), classes), /different months/);
  assert.throws(() => parseTaipeiCost(total, classes.replace(/^"115年 11月","工資類".*\r?\n/m, '')), /has no 工資類/);
  assert.throws(() => parseTaipeiCost(total.replace(/^"100年",[\d.]+/m, '"100年",12.3'), classes), /average to the year/);
  assert.throws(() => parseTaipeiCost(classes, total), /unexpected columns/);
});

test('new taipei: total only, months without a hole, and a changed base year is refused', () => {
  const v = parseNtpcCost(ntpc); assert.equal(v.size, 167); assert.deepEqual([v.get('2013-01')['總指數'], v.get('2026-11')['總指數']], [88.88, 121.32]);
  assert.throws(() => parseNtpcCost(ntpc.replace(/^110年5月.*\r?\n/m, '')), /2021-06 follows 2021-04/);
  assert.throws(() => parseNtpcCost(ntpc.replace(/^(\d+年\d+月),([\d.]+)/gm, (_, p, x) => `${p},${(x * .85).toFixed(4)}`)), /base may have changed/);
});

test('national: the items shared with Taipei plus building work', () => {
  const v = parseNationalCost(national); assert.equal(v.size, 431);
  assert.deepEqual([Object.keys(v.get('1991-01')).length, v.get('2026-11')['總指數'], v.get('2026-11')['建築工程'], v.get('2026-11')['勞務類']], [16, 120.71, 117.26, 124.13]);
  assert.throws(() => parseNationalCost(national.replaceAll('民國110年', '民國115年')), /base is 115年/);
  assert.throws(() => parseNationalCost(national.replaceAll('(一)工資類', '(一)薪資類')), /items missing/);
});

const T = 'https://tsis.dbas.gov.taipei/statis/webMain.aspx?funid=', N = 'https://data.ntpc.gov.tw/api/x/csv/file', W = 'https://ws.dgbas.gov.tw/x.xml';
const list = (...u) => JSON.stringify({ result: { distribution: u.map(resourceDownloadUrl => ({ resourceDownloadUrl })) } });
const pages = { [COST_API(133203)]: list(T + 1), [COST_API(133212)]: list(T + 2), [COST_API(125690)]: list(N), [COST_API(8246)]: list(W), [T + 1]: total, [T + 2]: classes, [N]: ntpc, [W]: national };
const web = (over = {}) => async u => { const x = { ...pages, ...over }[u]; return x == null ? new Response('', { status: 404 }) : new Response(x); };
const now = new Date('2026-12-22T09:30:00Z'), sources = ['cost-taipei', 'cost-ntpc', 'cost-national'];

test('fetch, import, read back; a rerun sends nothing and a restated month sends only that month', async () => {
  const db = openD1(); migrate(db);
  const all = await runFetch({ now, sources, costs: true, dryRun: true, since: '2020-01', fetchImpl: web() });
  assert.deepEqual(sources.map(s => all.sources[s].built.length), [83, 83, 83]);
  // The first run on a new site sends everything, without --since.
  const posted = [], api = async (m, p, b) => {
    if (m === 'GET') { const x = await worker.fetch(new Request('https://h' + p), { HOUSING_DB: db }); return { status: x.status, body: await x.json() }; }
    posted.push([p, b]); return { status: 201, body: p.endsWith('batches') ? await importBatch(db, b) : {} };
  }, sent = () => posted.filter(x => x[0].endsWith('batches')).map(x => [x[1].metric, x[1].period]);
  let r = await runFetch({ now, sources, api, fetchImpl: web() });
  assert.deepEqual(sources.map(s => [r.sources[s].batches.length, r.sources[s].batches.every(b => b.status === 'verified')]), [[551, true], [167, true], [431, true]]);
  const d = await priceIndex(db); assert.equal(d.complete, false); // the page still needs both home price indices
  assert.deepEqual(['taipei', 'ntpc', 'national'].map(k => [d.costs[k].periods.length, d.costs[k].values['總指數'].at(-1)]), [[551, 118.04], [167, 121.32], [431, 120.71]]);
  assert.equal(d.costs.taipei.values['工資類'][0], null);
  posted.length = 0; r = await runFetch({ now, sources, api, fetchImpl: web() }); assert.deepEqual(sent(), []);
  posted.length = 0; await runFetch({ now, sources, api, fetchImpl: web({ [N]: ntpc.replace('115年11月,121.32', '115年11月,121.33') }) });
  assert.deepEqual(sent(), [['ntpc_construction_cost', '2026-11']]);
});

test('failures stay per source, a late month is reported, and nothing runs until the site lists the metric', async () => {
  const r = await runFetch({ now, sources, costs: true, dryRun: true, since: '2026-01', fetchImpl: web({ [T + 2]: '<html>' }) });
  assert.deepEqual(sources.map(s => [r.sources[s].built.length, r.sources[s].checks]), [[0, 1], [11, 0], [11, 0]]); assert.match(r.sources['cost-taipei'].notes[0], /失敗/);
  const late = await runFetch({ now: new Date('2027-01-20T09:30:00Z'), sources: ['cost-ntpc'], costs: true, dryRun: true, since: '2026-11', fetchImpl: web() }); assert.equal(late.sources['cost-ntpc'].checks, 1);
  const off = await runFetch({ now, sources, dryRun: true, fetchImpl: web() }); assert.match(off.sources['cost-national'].notes[0], /略過/);
  assert.throws(() => findCostFile(list('https://example.com/x.csv'), 'data.ntpc.gov.tw'), /0 files/);
});
