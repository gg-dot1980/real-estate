import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch, supply } from '../src/store.js';
import { runFetch } from '../tools/fetch-sources.mjs';
import { parsePermitCsv, buildPermitBatches, parseUnsoldText, buildUnsoldBatches, PERMIT_URL } from '../tools/supply.mjs';

const fx = n => readFileSync(new URL('fixtures/' + n, import.meta.url), 'utf8');
const build = fx('moi-permit-10909.csv'), use = fx('moi-use-10909.csv'), unsold = fx('moi-unsold-113w26.txt');
const at = '2026-12-22T00:00:00Z';
const PAGE = 'https://www.moi.gov.tw/News_Content.aspx?n=9&s=317164';

test('permits: only 住宅, a dash is a real zero, and classes must add up to the total', () => {
  const p = parsePermitCsv(build, 'build');
  assert.deepEqual([...p.keys()], ['2020-09', '2020-10']);
  assert.deepEqual(p.get('2020-09'), { cases: { 台北市: 16, 新北市: 41 }, floor: { 台北市: 132279, 新北市: 308456 } });
  assert.throws(() => parsePermitCsv(build, 'use'), /expected 使用執照統計/);
  assert.throws(() => parsePermitCsv(build.replace(',41,16,', ',42,16,'), 'build'), /classes 57 != total 56/);
  assert.throws(() => parsePermitCsv(build.replace(',41,16,', ',,16,'), 'build'), /blank/);
  assert.match(PERMIT_URL('use', '2006-01', '2026-10'), /funid=c0850201.*ym=9501&ymt=11510$/);
});

test('unsold homes: six quarters per bulletin, counties must add up to 全國', () => {
  const q = parseUnsoldText(unsold);
  assert.deepEqual(q.map(x => x.period), ['2022Q3', '2022Q4', '2023Q1', '2023Q2', '2023Q3', '2023Q4']);
  assert.deepEqual(q.at(-1).values, { 台北市: 3782, 新北市: 20367 });
  assert.throws(() => parseUnsoldText(unsold.replace('20,367', '20,376')), /!= 全國/);
});

test('import and read back: gaps stay null, a rerun adds nothing, districts are refused', async () => {
  const db = openD1(); migrate(db);
  const parsed = { build: parsePermitCsv(build, 'build'), use: parsePermitCsv(use, 'use') };
  const bs = [...buildPermitBatches(parsed, { from: '2020-09', to: '2020-10', fetched_at: at }), ...buildUnsoldBatches(parseUnsoldText(unsold).filter(x => x.period !== '2023Q2'), { source_url: PAGE, published_at: '2024-06-27', fetched_at: at })];
  assert.equal(bs.length, 9);
  for (const b of bs) { const r = await importBatch(db, b); assert.equal(r.status, 'verified', JSON.stringify(r)); }
  for (const b of bs) assert.equal((await importBatch(db, { ...b, fetched_at: '2026-12-23T00:00:00Z' })).idempotent_replay, true);
  const s = (await supply(db)).series;
  assert.deepEqual(s.home_permit_floor.values['新北市'].build, [308456, 136008]);
  assert.deepEqual(s.unsold_new_homes.values['台北市'].all, [3754, 3752, 3699, null, 3721, 3782]);
  assert.equal(s.unsold_new_homes.source_url, PAGE);
  await assert.rejects(importBatch(db, { ...bs[0], batch_id: 'x-district', rows: [{ area: '板橋區', segment: 'build', value: 1 }] }), /area_out_of_scope/);
  const r = await worker.fetch(new Request('https://h/api/v1/supply'), { HOUSING_DB: db });
  assert.equal(r.status, 200); assert.equal((await r.json()).complete, true);
  const empty = openD1(); migrate(empty); assert.equal((await supply(empty)).complete, false);
});

test('fetch: both files are needed; an error page writes a check, not data', async () => {
  const now = new Date('2020-12-10T00:00:00Z'), ok = async u => new Response(u.includes('c0850101') ? build : use);
  let r = await runFetch({ fetchImpl: ok, now, sources: ['permit'], permit: true, since: '2020-09', dryRun: true });
  assert.equal(r.sources.permit.built.length, 4); assert.equal(r.sources.permit.checks, 0);
  r = await runFetch({ fetchImpl: async u => u.includes('c0850101') ? ok(u) : new Response('<html>Request Rejected</html>'), now, sources: ['permit'], permit: true, dryRun: true });
  assert.equal(r.sources.permit.built.length, 0); assert.equal(r.sources.permit.checks, 2);
  r = await runFetch({ fetchImpl: ok, now, sources: ['permit'], dryRun: true });
  assert.match(r.sources.permit.notes[0], /略過/);
});
