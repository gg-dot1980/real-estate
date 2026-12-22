import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch, supply } from '../src/store.js';
import { runFetch } from '../tools/fetch-sources.mjs';
import { parsePermitCsv, buildPermitBatches, parseUnsoldText, buildUnsoldBatches, parseBulletinList, findBulletinPdf, PERMIT_URL } from '../tools/supply.mjs';

const fx = n => readFileSync(new URL('fixtures/' + n, import.meta.url), 'utf8');
const build = fx('moi-permit-109.csv'), use = fx('moi-use-109.csv'), unsold = fx('moi-unsold-113w26.txt');
const at = '2026-12-22T00:00:00Z';
const PDF = 'https://ws.moi.gov.tw/Download.ashx?u=abc&n=def';
const old = fx('moi-unsold-110w38.txt');

test('permits: only 住宅, a dash is a real zero, classes and months must add up', () => {
  const p = parsePermitCsv(build, 'build');
  assert.equal(p.size, 12); assert.deepEqual([...p.keys()].slice(-2), ['2020-11', '2020-12']);
  assert.deepEqual(p.get('2020-09'), { cases: { 台北市: 16, 新北市: 41 }, floor: { 台北市: 132279, 新北市: 308456 } });
  assert.throws(() => parsePermitCsv(build, 'use'), /expected 使用執照統計/);
  const row = build.split('\n').find(l => l.startsWith('"109年 9月/ 新北市"')), edit = (a, b) => build.replace(row, row.replace(a, b));
  assert.throws(() => parsePermitCsv(edit(',41,', ',42,'), 'build'), /classes 57 != total 56/);
  assert.throws(() => parsePermitCsv(edit(',41,', ',,'), 'build'), /blank/);
  assert.throws(() => parsePermitCsv(edit(',56,', ',57,').replace(',41,-', ',42,-'), 'build'), /!= (year|total)/);
  assert.match(PERMIT_URL('use', '2006-01', '2026-10'), /funid=c0850201.*ym=9501&ymt=11510$/);
});

test('unsold homes: six quarters per bulletin, checked against 全國 and the quarterly change', () => {
  const q = parseUnsoldText(unsold).items;
  assert.deepEqual(q.map(x => x.period), ['2022Q3', '2022Q4', '2023Q1', '2023Q2', '2023Q3', '2023Q4']);
  assert.deepEqual(q.at(-1).values, { 台北市: 3782, 新北市: 20367 });
  assert.throws(() => parseUnsoldText(unsold.replace('18,241', '18,214')), /!= 全國/);
  assert.throws(() => parseUnsoldText(unsold.replace('20,367', '20,376')), /change/);
  const o = parseUnsoldText(old); // 舊名「新建餘屋(待售)住宅」
  assert.equal(o.published_at, '2021-09-13'); assert.deepEqual(o.items.at(-1), { period: '2020Q4', values: { 台北市: 4226, 新北市: 14474 } });
  const merged = buildUnsoldBatches([{ ...o, source_url: PDF }, { items: [{ period: '2020Q4', values: { 台北市: 4251, 新北市: 14732 } }], source_url: PDF }], { fetched_at: at });
  assert.equal(merged.length, 6); assert.equal(merged.at(-1).rows[1].value, 14732);
});

test('bulletin list: newest first, only titles about unsold homes', () => {
  const a = (s, t) => `<a href="News_Content.aspx?n=9&s=${s}" title="${t}">`;
  assert.deepEqual(parseBulletinList(a(5, '115年第7週內政統計通報(待售新成屋宅數)') + a(9, '115年第29週內政統計通報(114年下半年待售新成屋)') + a(12, '115年第48週內政統計通報(移民)')).map(u => u.split('s=')[1]), ['9', '5']);
  assert.equal(findBulletinPdf('<a href="https://ws.moi.gov.tw/Download.ashx?u=a&amp;n=b" title="[另開新視窗]115年第29週內政統計通報_低度用電.pdf">'), 'https://ws.moi.gov.tw/Download.ashx?u=a&n=b');
});

test('import and read back: gaps stay null, a rerun adds nothing, districts are refused', async () => {
  const db = openD1(); migrate(db);
  const parsed = { build: parsePermitCsv(build, 'build'), use: parsePermitCsv(use, 'use') };
  const bs = [...buildPermitBatches(parsed, { from: '2020-09', to: '2020-10', fetched_at: at }), ...buildUnsoldBatches([{ items: parseUnsoldText(unsold).items.filter(x => x.period !== '2023Q2'), source_url: PDF, published_at: '2024-06-27' }], { fetched_at: at })];
  assert.equal(bs.length, 9);
  for (const b of bs) { const r = await importBatch(db, b); assert.equal(r.status, 'verified', JSON.stringify(r)); }
  for (const b of bs) assert.equal((await importBatch(db, { ...b, fetched_at: '2026-12-23T00:00:00Z' })).idempotent_replay, true);
  const s = (await supply(db)).series;
  assert.deepEqual(s.home_permit_floor.values['新北市'].build, [308456, 136008]);
  assert.deepEqual(s.unsold_new_homes.values['台北市'].all, [3754, 3752, 3699, null, 3721, 3782]);
  assert.equal(s.unsold_new_homes.source_url, PDF);
  await assert.rejects(importBatch(db, { ...bs[0], batch_id: 'x-district', rows: [{ area: '板橋區', segment: 'build', value: 1 }] }), /area_out_of_scope/);
  const r = await worker.fetch(new Request('https://h/api/v1/supply'), { HOUSING_DB: db });
  assert.equal(r.status, 200); assert.equal((await r.json()).complete, true);
  const empty = openD1(); migrate(empty); assert.equal((await supply(empty)).complete, false);
});

test('fetch: both files are needed; an error page writes a check, not data', async () => {
  const now = new Date('2020-12-10T00:00:00Z'), ok = async u => new Response(u.includes('c0850101') ? build : use);
  let r = await runFetch({ fetchImpl: ok, now, sources: ['permit'], permit: true, since: '2020-09', dryRun: true });
  assert.equal(r.sources.permit.built.length, 6); assert.equal(r.sources.permit.checks, 0);
  r = await runFetch({ fetchImpl: async u => u.includes('c0850101') ? ok(u) : new Response('<html>Request Rejected</html>'), now, sources: ['permit'], permit: true, dryRun: true });
  assert.equal(r.sources.permit.built.length, 0); assert.equal(r.sources.permit.checks, 2);
  r = await runFetch({ fetchImpl: ok, now, sources: ['permit'], dryRun: true });
  assert.match(r.sources.permit.notes[0], /略過/);
});
