import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch, renewal } from '../src/store.js';
import { runFetch, backoff } from '../tools/fetch-sources.mjs';
import { parseRenewalCsv, buildRenewalBatches, RENEWAL_URL } from '../tools/renewal.mjs';

backoff.ms = 1;
const csv = readFileSync(new URL('fixtures/nlma-renewal.csv', import.meta.url), 'utf8'), at = '2026-12-22T00:00:00Z', opt = { fetched_at: at, raw_sha256: 'a'.repeat(64) };

test('list: both cities only, cut-off is national, unreadable rows stop the import', () => {
  const l = parseRenewalCsv(csv);
  assert.equal(l.through, '2025-09-01');
  assert.deepEqual(l.cases.map(c => [c.area, c.kind, c.date, c.size]), [['新莊區', 'rebuild', '2025-08-08', 3792.68], ['北投區', 'rebuild', '2025-08-05', 1627.7], ['三峽區', 'upkeep', '2003-11-13', 6919.31]]);
  assert.equal(parseRenewalCsv(csv.replace(/\n/g, '\r\n')).cases.length, 3);
  assert.throws(() => parseRenewalCsv(csv.replace('新莊區,', '新莊,')), /unknown district/);
  assert.throws(() => parseRenewalCsv(csv.replace('重建,新北', '其他,新北')), /unknown kind/);
  assert.throws(() => parseRenewalCsv(csv.replace('2025/8/8', '114/8/8')), /bad date/);
  assert.throws(() => parseRenewalCsv(csv.replace('6919.31', '')), /bad area/);
  assert.throws(() => parseRenewalCsv(csv + csv.split('\n')[1] + '\n'), /listed twice/);
  assert.throws(() => parseRenewalCsv('<html>Request Rejected</html>'), /unexpected columns/);
});

test('import and read back: zeros are real, a longer list only changes the last years', async () => {
  const db = openD1(); migrate(db);
  assert.equal((await renewal(db)).complete, false);
  const first = buildRenewalBatches(parseRenewalCsv(csv), { ...opt, from: '2003' });
  assert.equal(first.length, 23 * 2);
  for (const b of first) { const r = await importBatch(db, b); assert.equal(r.status, 'verified', JSON.stringify(r)); }
  const read = async () => (await worker.fetch(new Request('https://h/api/v1/renewal'), { HOUSING_DB: db })).json();
  let r = await read();
  assert.equal(r.complete, true); assert.equal(r.through, '2025-09-01'); assert.deepEqual([r.years[0], r.years.at(-1), r.years.length], ['2003', '2025', 23]);
  assert.equal(Object.keys(r.cases).length, 41); assert.equal(r.cases['新莊區'].rebuild.at(-1), 1); assert.equal(r.area['新莊區'].rebuild.at(-1), 3793);
  assert.equal(r.cases['三峽區'].upkeep[0], 1); assert.equal(r.cases['平溪區'].rebuild.at(-1), 0);
  const longer = csv + '重建,臺北市,大安區,新案,500,民間自辦,某公司,2026/2/3\n', next = buildRenewalBatches(parseRenewalCsv(longer), { ...opt, from: '2003' });
  assert.equal(first.filter(b => !next.some(n => n.batch_id === b.batch_id)).length, 2); // only 2025 is sent again, now a full year
  for (const b of next) await importBatch(db, b);
  r = await read(); assert.equal(r.through, '2026-02-03'); assert.equal(r.cases['大安區'].rebuild.at(-1), 1); assert.equal(r.cases['新莊區'].rebuild.at(-2), 1);
});

test('fetch: waits for the site, refuses a shorter list, records a failure', async () => {
  const now = new Date('2026-12-22T09:30:00Z'), web = async u => u === RENEWAL_URL ? new Response(csv) : new Response('', { status: 404 }), go = o => runFetch({ now, sources: ['renewal'], dryRun: true, fetchImpl: web, ...o });
  assert.match((await go({})).sources.renewal.notes[0], /略過/);
  assert.equal((await go({ renewal: true, since: '2024-01' })).sources.renewal.built.length, 4);
  const site = period => async () => ({ status: 200, body: { version: '0.9.0', metrics: [{ metric: 'renewal_cases', actual_period: period }] } });
  assert.equal((await go({ api: site('2025') })).sources.renewal.built.length, 6);
  let r = await go({ api: site('2026') }); assert.equal(r.sources.renewal.built.length, 0); assert.match(r.sources.renewal.notes[0], /already has 2026/);
  r = await go({ renewal: true, fetchImpl: async () => new Response('', { status: 503 }) }); assert.equal(r.sources.renewal.checks, 1);
});
