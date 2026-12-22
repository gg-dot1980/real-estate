import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch } from '../src/store.js';
import { runFetch } from '../tools/fetch-sources.mjs';
import { parseLvrCsv, parseLvrRange, parseLvrHistory, assertContiguous, seasonsBetween, lastLvrPeriod, buildLvrBatches, median } from '../tools/lvr.mjs';

const HEAD = '鄉鎮市區,交易標的,交易年月日,交易筆棟數,建物型態,主要用途,建築完成年月,建物移轉總面積平方公尺,建物現況格局-房,總價元,車位移轉總面積平方公尺,車位總價元,備註,編號,解約情形';
let serial = 0;
// Default: 100 坪-free numbers — 330.5785 m² = 100 坪, 5,000 萬 → 50 萬/坪.
const row = (o = {}) => { const d = { area: '大安區', what: '房地(土地+建物)', sold: '1150805', n: '土地1建物1車位0', type: '公寓(5樓含以下無電梯)', use: '住家用', built: '0700101', m2: '330.5785', rooms: '3', price: '50000000', pm2: '0.0', pp: '0', note: '', id: 'ID' + ++serial, cancel: '', ...o };
  return [d.area, d.what, d.sold, d.n, d.type, d.use, d.built, d.m2, d.rooms, d.price, d.pm2, d.pp, d.note, d.id, d.cancel].join(','); };
const csv = rows => '\uFEFF' + [HEAD, 'english header', ...rows].join('\r\n') + '\r\n';
const sale = (rows, pub) => parseLvrCsv(csv(rows), 'a_lvr_land_a.csv', pub), pre = rows => parseLvrCsv(csv(rows), 'a_lvr_land_b.csv');
const park = { what: '房地(土地+建物)+車位', n: '土地1建物1車位1' };

test('unit price removes the parking space, and is left out when parking is not separated', () => {
  const [a, b, c] = sale([row({ ...park, m2: String(110 * 3.305785), pm2: String(10 * 3.305785), price: '52000000', pp: '2000000' }), row({ ...park, pm2: '33', pp: '0' }), row({ ...park, pm2: '0.0', pp: '2000000' })]);
  assert.ok(Math.abs(a.unit - 50) < 1e-9); assert.equal(a.total, 5200);
  assert.equal(b.unit, null); assert.equal(b.total, 5000); assert.equal(c.unit, null);
});

test('only ordinary homes count; handovers of presale homes are not counted twice', () => {
  const none = [{ what: '土地' }, { what: '車位' }, { type: '其他' }, { use: '商業用' }, { use: '見其他登記事項', rooms: '0' }, { note: '親友、員工、共有人或其他特殊關係間之交易；' }, { note: '政府機關標讓售；' }, { m2: '0.02', price: '4831' },
    { note: '預售屋、或土地及建物分件登記案件；', built: '1150601' }, { sold: '1100805', built: '1150601' }];
  assert.deepEqual(sale(none.map(row)), []);
  assert.equal(sale([row({ use: '見其他登記事項' })]).length, 1);
  assert.equal(pre([row({ cancel: '1150810全部解約' })]).length, 0);
  assert.equal(pre([row({ built: '' })])[0].segment, 'presale');
});

test('new home = completed less than 2 years before the sale; no completion date = existing', () => {
  assert.deepEqual(sale([row({ built: '1130901' }), row({ built: '1130701' }), row({ built: '' })]).map(d => d.segment), ['new', 'existing', 'existing']);
});

test('several buildings in one deal and implausible prices give a count but no price', () => {
  const [multi, typo] = sale([row({ n: '土地2建物2車位0' }), row({ price: '50000' })]);
  assert.equal(multi.unit, null); assert.equal(multi.total, null); assert.equal(typo.unit, null);
  assert.throws(() => sale([row({ area: '不存在區' })]), /unknown district/);
});

test('package ranges: parsed from build_time.xml, seasons mapped, gaps refused', () => {
  const r = parseLvrRange('<lvr_time>資料內容：登記日期自 110年6月11 至 110年9月10日之買賣案件</lvr_time>');
  assert.deepEqual(r, { from: '2021-06-11', to: '2021-09-10' });
  assert.deepEqual(seasonsBetween('2025-12-01', '2026-09-10').map(s => s.season), ['114S4', '115S1', '115S2', '115S3']);
  // Older packages end on other days: month end up to 106S3, the 10th of the month before up to 109S2.
  const old = seasonsBetween('2012-08-01', '2021-06-10');
  assert.deepEqual([old[0], old.find(s => s.season === '106S4'), old.find(s => s.season === '109S3')], [{ season: '101S4', from: '2012-08-01', to: '2012-10-31' }, { season: '106S4', from: '2017-08-01', to: '2017-11-10' }, { season: '109S3', from: '2020-05-11', to: '2020-09-10' }]);
  assert.deepEqual(assertContiguous(old), { from: '2012-08-01', to: '2021-06-10' });
  assert.equal(parseLvrCsv(csv([row({ ...park, pm2: '33', pp: '2000000' })]).replace('車位移轉總面積平方公尺', '車位移轉總面積(平方公尺)'), 'a_lvr_land_a.csv').length, 1);
  assert.deepEqual(assertContiguous([{ from: '2021-09-11', to: '2021-12-10' }, r]), { from: '2021-06-11', to: '2021-12-10' });
  assert.throws(() => assertContiguous([r, { from: '2021-09-21', to: '2021-09-30' }]), /not contiguous/);
  assert.equal(lastLvrPeriod('2026-12-10'), '2026-08'); assert.equal(lastLvrPeriod('2027-02-28'), '2026-10');
  assert.deepEqual(parseLvrHistory("downloadLast('20261011') downloadLast('20261001') downloadLast('20261011')"), ['20261001', '20261011']);
  assert.equal(median([3, 1, 2, 10]), 2.5); assert.equal(median([]), null);
});

const opts = { from: '2026-07', to: '2026-08', fetched_at: '2026-12-22T06:00:00Z' };
const site = () => { const db = openD1(); migrate(db); const env = { HOUSING_DB: db, RE_APP_VERSION: 'test' };
  return { db, get: async p => (await worker.fetch(new Request('https://h.test' + p), env)).json() }; };

test('batches import and /api/v1/prices keeps gaps null, zeros real, and city medians from deals', async () => {
  const { db, get } = site();
  assert.equal((await get('/api/v1/prices')).complete, false);
  const deals = sale([row({ sold: '1150705' }), row(), row({ price: '60000000' }), row({ area: '中正區', price: '100000000' })]);
  const batches = buildLvrBatches(deals, opts);
  for (const b of batches) { const r = await importBatch(db, b); assert.equal(r.status, 'verified', JSON.stringify(r.problems)); }
  const p = await get('/api/v1/prices');
  assert.deepEqual(p.periods, ['2026-07', '2026-08']);
  assert.deepEqual(p.areas['大安區'].existing, { n: [1, 2], u: [50, 55], un: [1, 2], m: [50, 55], t: [5000, 5500], tn: [1, 2] });
  assert.deepEqual(p.areas['台北市'].existing.u, [50, 60]); assert.deepEqual(p.areas['台北市'].existing.n, [1, 3]);
  assert.deepEqual(p.areas['中正區'].existing.u, [null, 100]); assert.deepEqual(p.areas['平溪區'].existing.n, [0, 0]);
  // Same numbers again: idempotent. One more deal at the median: value unchanged, sample revised.
  assert.equal((await importBatch(db, buildLvrBatches(deals, opts)[0])).idempotent_replay, true);
  for (const b of buildLvrBatches([...deals, ...sale([row({ price: '55000000' })])], opts)) await importBatch(db, b);
  const q = (await get('/api/v1/prices')).areas['大安區'].existing;
  assert.deepEqual([q.n[1], q.u[1], q.un[1]], [3, 55, 3]);
});

test('older months carry only the segments that are comparable; the default answer is 60 months, range=all has everything', async () => {
  const { db, get } = site(), at = (ym, built) => row({ sold: `${+ym.slice(0, 4) - 1911}${ym.slice(5)}05`, built });
  const deals = sale([at('2012-08', '0700101'), at('2012-08', '1010601'), at('2020-07', '1090601'), at('2026-08', '0700101')]);
  const all = buildLvrBatches(deals, { ...opts, from: '2012-08' }), seg = p => [...new Set(all.find(b => b.metric === 'home_sales' && b.period === p).rows.map(r => r.segment))];
  assert.deepEqual([seg('2012-08'), seg('2020-07'), seg('2021-09')], [['existing'], ['new', 'existing'], ['presale', 'new', 'existing']]);
  for (const b of all.filter(b => ['2012-08', '2020-07', '2021-09', '2026-08'].includes(b.period))) assert.equal((await importBatch(db, b)).status, 'verified');
  const early = all.find(b => b.metric === 'home_sales' && b.period === '2012-08');
  await assert.rejects(importBatch(db, { ...early, batch_id: 'x-presale', rows: early.rows.map(r => ({ ...r, segment: 'presale' })) }), /segment_out_of_scope/);
  const p = await get('/api/v1/prices'), full = await get('/api/v1/prices?range=all');
  assert.equal(p.periods.length, 60); assert.deepEqual(p.first, { existing: '2012-08', new: '2020-07', presale: '2021-09' }); assert.deepEqual(full.first, p.first);
  assert.equal(full.periods.length, 169); assert.equal(full.areas['台北市'].existing.u[0], 50); assert.equal(full.areas['台北市'].new.n[0], null); assert.equal(full.areas['台北市'].new.n[95], 1);
  assert.equal((await get('/api/v1/prices?range=x')).error, 'bad_range');
});

test('a republished 編號 counts once, using the newest package', () => {
  const old = sale([row({ id: 'X', sold: '1150705' })], '2026-09-10'), fresh = sale([row({ id: 'X', price: '60000000' })], '2026-10-10');
  for (const deals of [[...old, ...fresh], [...fresh, ...old]]) {
    const b = buildLvrBatches(deals, opts), n = p => b.find(x => x.metric === 'home_sales' && x.period === p).expect.total;
    assert.deepEqual([n('2026-07'), n('2026-08')], [0, 1]);
  }
});

test('fetch pass: joins season, history and current packages; a missing package writes no data', async () => {
  const range = (a, b) => `登記日期 ${a}至 ${b}之買賣案件`;
  const packs = { 'season=115S3': ['115年6月11日', '115年9月10日'], 'season=115S2': ['115年3月11日', '115年6月10日'], 'fileName=20261211': ['115年9月11日', '115年11月30日'], 'Download?type=zip': ['115年12月1日', '115年12月10日'] };
  let broken = false;
  const fetchImpl = async url => {
    if (url.includes('ajax_list')) return new Response("downloadLast('20261211')");
    const k = Object.keys(packs).find(x => url.includes(x));
    return !k || (broken && k.includes('20261211')) ? new Response('<html>系統訊息</html>') : new Response('PK' + k);
  };
  const unzip = (buf, names) => Object.fromEntries(names.map(n => [n, n.endsWith('xml') ? range(...packs[buf.toString().slice(2)]) : csv(n === 'a_lvr_land_a.csv' && buf.toString().includes('115S3') ? [row()] : [])]));
  const run = extra => runFetch({ fetchImpl, unzip, now: new Date('2026-12-22T06:00:00Z'), sources: ['lvr'], dryRun: true, lvr: true, since: '2026-06', ...extra });
  const ok = (await run()).sources.lvr;
  assert.equal(ok.checks, 0); assert.match(ok.notes[0], /2026-03-11 至 2026-12-10，產出 2026-06 至 2026-08/);
  assert.equal(ok.built.find(b => b.metric === 'home_sales' && b.period === '2026-08').expect.total, 1);
  broken = true;
  const bad = (await run()).sources.lvr;
  assert.equal(bad.built.length, 0); assert.equal(bad.checks, 4); assert.match(bad.notes[0], /not a zip/);
  assert.match((await run({ lvr: false })).sources.lvr.notes[0], /略過/);
  // Already imported on the publication day: nothing is downloaded again until the next one.
  const api = async () => ({ status: 200, body: { metrics: [{ metric: 'home_sales', verified_at: '2026-12-21T09:20:00Z' }] } });
  assert.match((await run({ api, lvr: undefined, since: undefined })).sources.lvr.notes[0], /2026-12-21 批次已匯入/);
});
