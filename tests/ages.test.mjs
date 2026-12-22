import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch } from '../src/store.js';
import { runFetch, backoff } from '../tools/fetch-sources.mjs';
import { NTPC_CODES, TAIPEI_CODES, NTPC_AGE_CHECK, bandOf, parseNtpcAges, parseTaipeiAges, buildNtpcAgeBatch, buildTaipeiAgeBatch } from '../tools/ages.mjs';

backoff.ms = 1;
const clone = x => JSON.parse(JSON.stringify(x)), when = { period: '2026-12', fetched_at: '2026-12-22T00:00:00Z' };
// New Taipei: completed in 115 (0 years), 86 (29), 85 (30), 65 (50); 1 = no date; 663 = typing error in the source.
const years = [[115, 100], [86, 200], [85, 300], [65, 400], [1, 70], [663, 1]];
const files = Object.fromEntries(Object.entries(NTPC_CODES).map(([a, c]) => [a, years.map(([DD16Y, BuildCount]) => ({ DD46: c, DD16Y, BuildCount, BuildArea_sum: 1 }))]));
const check = Object.values(NTPC_CODES).map(c => ({ DD46: c, DD16Y: 85, CT: 1000 }));
// Taipei: per district one building listed on two parcels, a different one with the same count, and an old house.
const codes = Object.keys(TAIPEI_CODES), row = (o, AA46, x) => ({ OBJECTID: o, AA46, AA48: '0' + AA46, fageavg: 30, fagemin: 30, fagemax: 30, sumdd08: 500.5, ct: 10, DD12: '04', DD13H: '5', ...x });
const parcels = codes.flatMap((c, i) => [row(i * 4 + 1, c), row(i * 4 + 2, c), row(i * 4 + 3, c, { sumdd08: 501 }), row(i * 4 + 4, c, { ct: 1, fageavg: 55, fagemin: 55, fagemax: 55 })]);
const totals = codes.map((c, i) => ({ AA46: c, buildings: 31, parcels: 4, first: i * 4 + 1, last: i * 4 + 4 }));

test('bands start on the round year', () => assert.deepEqual([0, 9, 10, 29, 30, 49, 50, 116].map(bandOf), ['lt10', 'lt10', 'y10', 'y20', 'y30', 'y40', 'y50', 'y50']));

test('new taipei: undated and impossible years are kept apart, and the second statistic must agree', () => {
  assert.deepEqual(parseNtpcAges(files, check, 115)['板橋區'], { lt10: 100, y10: 0, y20: 200, y30: 300, y40: 0, y50: 400, undated: 71 });
  const wrong = clone(files); wrong['板橋區'][0].DD46 = '01'; assert.throws(() => parseNtpcAges(wrong, check, 115), /板橋區 has a bad row/);
  const less = clone(files); less['林口區'] = less['林口區'].slice(2); assert.throws(() => parseNtpcAges(less, check, 115), /林口區 700 dated/);
  assert.throws(() => parseNtpcAges({ ...files, 永和區: [] }, check, 115), /永和區 is empty/);
});

test('taipei: a building on several parcels counts once, and missing rows are noticed', () => {
  assert.deepEqual(parseTaipeiAges(parcels, totals)['大安區'], { lt10: 0, y10: 0, y20: 0, y30: 20, y40: 0, y50: 1 });
  assert.throws(() => parseTaipeiAges(parcels.slice(1), totals), /do not add up/);
  assert.throws(() => parseTaipeiAges([...parcels, parcels[0]], totals), /bad row 1$/);
  assert.throws(() => parseTaipeiAges(parcels, totals.slice(1)), /11\/12/);
});

test('import and read back', async () => {
  const db = openD1(); migrate(db);
  const read = async () => (await worker.fetch(new Request('https://h/api/v1/ages'), { HOUSING_DB: db })).json();
  assert.equal((await read()).complete, false);
  const n = buildNtpcAgeBatch(parseNtpcAges(files, check, 115), when), t = buildTaipeiAgeBatch(parseTaipeiAges(parcels, totals), when);
  for (const b of [n, t]) { const r = await importBatch(db, b); assert.equal(r.status, 'verified', JSON.stringify(r)); }
  const r = await read(); assert.equal(r.complete, true);
  assert.deepEqual(r.cities['新北市'].values['板橋區'].undated, [71]); assert.deepEqual(r.cities['台北市'].values['大安區'].y30, [20]); assert.equal(r.cities['台北市'].values['大安區'].undated, undefined);
  await assert.rejects(importBatch(db, { ...t, batch_id: 'x-1', rows: [...t.rows, { area: '大安區', segment: 'undated', value: 1 }] }), /segment_out_of_scope/);
  assert.equal((await importBatch(db, { ...n, batch_id: 'x-2', rows: n.rows.slice(1) })).status, 'rejected');
});

test('fetch: one snapshot a month, each city on its own, and nothing before the site lists the metric', async () => {
  const now = new Date('2026-12-31T17:00:00Z'), json = x => new Response(JSON.stringify(x)); // already January in Taipei
  const web = async u => {
    if (u === NTPC_AGE_CHECK) return json(check);
    if (u.includes('HY_DD16YCountM')) return json(Object.values(files).find(f => f[0].DD46 === u.slice(-2)));
    const q = new URL(u).searchParams; if (q.has('outStatistics')) return json({ features: totals.map(attributes => ({ attributes })) });
    const [from, to] = q.get('where').match(/\d+/g).map(Number); return json({ features: parcels.filter(p => p.OBJECTID >= from && p.OBJECTID < to).map(attributes => ({ attributes })) });
  };
  const sources = ['ntpc-age', 'taipei-age'], built = r => sources.map(s => r.sources[s].built.length);
  let r = await runFetch({ fetchImpl: web, now, sources, ages: true, dryRun: true });
  assert.deepEqual(built(r), [1, 1]); assert.equal(r.sources['ntpc-age'].built[0].period, '2027-01');
  assert.equal(r.sources['ntpc-age'].built[0].rows.find(x => x.area === '板橋區' && x.segment === 'y20').value, 0); // completed in 86: 30 years from January 116
  r = await runFetch({ fetchImpl: async u => u.includes('maps.land') ? json({ error: { message: 'down' } }) : web(u), now, sources, ages: true, dryRun: true });
  assert.deepEqual(built(r), [1, 0]); assert.match(r.sources['taipei-age'].notes[0], /失敗：taipei-age: down/);
  const calls = [], api = have => async (m, p, body) => { calls.push([p, body]); return { status: 200, body: p.endsWith('status') ? { version: '0.9.0', metrics: have } : { status: 'verified' } }; };
  r = await runFetch({ api: api([{ metric: 'ntpc_building_age', actual_period: '2027-01' }]), fetchImpl: async () => new Response('', { status: 503 }), now, sources });
  assert.deepEqual(built(r), [0, 0]); assert.match(r.sources['ntpc-age'].notes[0], /已有/); assert.match(r.sources['taipei-age'].notes[0], /尚未提供/); assert.equal(calls.length, 1);
  await runFetch({ api: api([{ metric: 'taipei_building_age', actual_period: '2026-12' }]), fetchImpl: async () => new Response('', { status: 503 }), now, sources: ['taipei-age'] });
  assert.equal(calls.at(-1)[1].source_id, 'taipei-land'); assert.equal(calls.at(-1)[1].checks[0].metric, 'taipei_building_age');
});
