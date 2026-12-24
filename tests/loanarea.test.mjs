import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openD1, migrate } from './d1-shim.mjs';
import { importBatch, mortgage, loanAreas } from '../src/store.js';
import { runFetch } from '../tools/fetch-sources.mjs';
import { LOAN_TABLES, findLoanTable, parseLoanTable, mergeLoanTables, buildLoanAreaBatches } from '../tools/loanarea.mjs';
import { TAIPEI_DISTRICTS, NTPC_DISTRICTS } from '../src/registry.js';

const at = '2026-12-22T00:00:00Z', now = new Date(at);
const row = c => `<table:table-row>${c.map(v => `<table:table-cell><text:p>${v}</text:p></table:table-cell>`).join('')}<table:table-cell table:number-columns-repeated="30"/></table:table-row>`, th = v => v.toLocaleString('en-US');
// Every district has the same average, so the weighted average equals the city's. 坪林區 and 烏來區 have too few loans to be listed.
const listed = [['台北市', TAIPEI_DISTRICTS], ['新北市', NTPC_DISTRICTS.filter(a => !['坪林區', '烏來區'].includes(a))]];
const make = ({ quarters = ['2026Q2', '2026Q3'], hidden = 7, over = {} } = {}) => {
  const basic = ['樣本數', '平均授信餘額(千元)', '平均授信額度(千元)', '平均鑑估值 (千元)', '核貸成數(%)-算術平均', '核貸成數(%)-加權平均', '平均貸款利率(%)'], t = { city: [], area: [], cityRatio: [], areaRatio: [] };
  for (const p of quarters) for (const [c, list] of listed) {
    const loan = c === '台北市' ? 21000 : 14000, v = n => [th(n), '1', th(loan), th(loan / .7), '1.00', '70.00', '2.44'], n = list.length * 1000 + (c === '新北市' ? hidden : 0);
    t.city.push([p, c, ...v(n)]); t.cityRatio.push([p, c, th(n), '101.00']);
    for (const a of list) { t.area.push([p, c, a, ...(over[a] || v(1000))]); t.areaRatio.push([p, c, a, '1,000', '99.50']); }
  }
  t.area.push([quarters[0], '台中市', '大甲區', '40', '1', '1', '1', '1', '1', '1']);
  const ods = (k, head) => row([LOAN_TABLES[k].file.replace(' ', '-')]) + [head, ...t[k]].map(row).join('');
  return { city: ods('city', ['期別', '縣市', ...basic]), area: ods('area', ['期別', '縣市', '行政區域', ...basic]), cityRatio: ods('cityRatio', ['資料期別', '縣市別', '樣本數', '鑑價成數(%)']), areaRatio: ods('areaRatio', ['期別', '縣市', '行政區域', '樣本數', '鑑價成數(%)']) };
};
const merge = xml => mergeLoanTables(Object.fromEntries(Object.entries(LOAN_TABLES).map(([k, t]) => [k, parseLoanTable(xml[k], t)])));
const links = Object.entries(LOAN_TABLES).map(([k, t]) => `<a title='${t.file}.ods(附件下載,另開新視窗)' href='fileRename/fileRename.aspx?${k}'>`).join('');

test('district loans: four tables become one, and small districts stay absent', () => {
  const m = merge(make()), q = m.get('2026Q3');
  assert.deepEqual([...m.keys()], ['2026Q2', '2026Q3']); assert.equal(Object.keys(q).length, 12 + 27 + 2); assert.equal(q['坪林區'], undefined);
  assert.deepEqual(q['大安區'], { n: 1000, loan: 21000, appraisal: 30000, ltv: 70, rate: 2.44, ratio: 99.5 }); assert.equal(q['台北市'].ratio, 101);
});

test('district loans: tables that disagree are refused', () => {
  assert.throws(() => merge(make({ hidden: 19 })), /add up/); // two hidden districts hold at most 18 loans
  assert.throws(() => merge(make({ over: { 大安區: ['999', '1', '21,000', '30,000', '1', '70.00', '2.44'] } })), /differs between tables/);
  assert.throws(() => merge(make({ over: { 大安區: ['1,000', '1', '21,000', '30,000', '1', '75.00', '2.44'] } })), /not loan/);
  assert.throws(() => merge(make({ over: { 大安區: ['1,000', '1', '42,000', '60,000', '1', '70.00', '2.44'] } })), /average to the city/);
  assert.throws(() => merge(make({ over: { 大安區: ['1,000', '1', '', '30,000', '1', '70.00', '2.44'] } })), /bad loan/);
  assert.throws(() => merge(make({ quarters: ['2026Q1', '2026Q3'] })), /contiguous/);
  const x = make(); assert.throws(() => merge({ ...x, area: x.area.replaceAll('大安區', '大安') }), /unknown district/); assert.throws(() => merge({ ...x, area: x.city }), /title or header/);
  assert.match(findLoanTable(links, LOAN_TABLES.areaRatio), /\?areaRatio$/); assert.equal(findLoanTable(links.replaceAll('流量', '存量'), LOAN_TABLES.area), null);
});

test('district loans: import and read back only the latest quarter all metrics share', async () => {
  const db = openD1(); migrate(db); assert.equal((await mortgage(db)).districts, null);
  const all = buildLoanAreaBatches(merge(make()), { from: '2026Q2', fetched_at: at }); assert.equal(all.length, 6);
  for (const b of all.filter(b => b.period === '2026Q2' || b.metric !== 'district_loan_rate')) assert.equal((await importBatch(db, b)).status, 'verified', b.batch_id);
  assert.equal((await mortgage(db)).districts.period, '2026Q2');
  for (const b of all) await importBatch(db, { ...b, fetched_at: '2026-12-23T00:00:00Z' });
  const priced = { batch_id: 'x-price', metric: 'home_type_price', source_id: 'moi-lvr', period: '2026Q2', source_url: 'https://plvr.land.moi.gov.tw/x', quality: 'official', fetched_at: at, rows: [['大安區', 'all', 102.88, 925], ['大安區', 'lift', 120, 400], ['坪林區', 'all', 9, 12]].map(([area, segment, value, sample]) => ({ area, segment, value, sample })) };
  assert.equal((await importBatch(db, priced)).status, 'verified');
  const { districts: d } = await mortgage(db); assert.equal(d.period, '2026Q3'); assert.equal(Object.keys(d.areas).length, 41); assert.equal(d.price_period, '2026Q2'); assert.deepEqual([d.areas['大安區'].price, d.areas['大安區'].deals], [102.88, 925]); assert.deepEqual(d.areas['板橋區'], { loan: 14000, appraisal: 20000, ltv: 70, ratio: 99.5, rate: 2.44, n: 1000 });
});

test('district loans: the whole history keeps absent districts and quarters empty', async () => {
  const db = openD1(); migrate(db); assert.equal((await loanAreas(db)).complete, false);
  // 三芝區 is listed in the second quarter only.
  const m = merge(make()); delete m.get('2026Q2')['三芝區'];
  const all = buildLoanAreaBatches(m, { from: '2026Q2', fetched_at: at });
  for (const b of all.filter(b => b.metric !== 'district_loan_rate')) await importBatch(db, b);
  assert.equal((await loanAreas(db)).complete, false);
  for (const b of all) await importBatch(db, b);
  const d = await loanAreas(db); assert.equal(d.complete, true); assert.deepEqual(d.periods, ['2026Q2', '2026Q3']); assert.equal(d.areas['坪林區'], undefined); assert.match(d.source_url, /^https:/);
  assert.deepEqual(d.areas['大安區'], { n: [1000, 1000], loan: [21000, 21000], appraisal: [30000, 30000], ltv: [70, 70], ratio: [99.5, 99.5], rate: [2.44, 2.44] });
  assert.deepEqual([d.areas['三芝區'].n, d.areas['三芝區'].rate], [[null, 1000], [null, 2.44]]); assert.equal(d.areas['台北市'].ratio[1], 101);
});

test('district loans: fetched only when the next quarter is due; a failure writes checks', async () => {
  const xml = make(); let calls = 0;
  const fetchImpl = async u => { calls++; return new Response(u.includes('docDetail') ? links : 'PK' + u.split('?')[1]); }, unzip = buf => ({ 'content.xml': xml[buf.toString().slice(2)] });
  const run = o => runFetch({ now, dryRun: true, sources: ['loanarea'], fetchImpl, unzip, ...o }).then(r => r.sources.loanarea);
  assert.equal((await run({ loanarea: true })).built.length, 6); assert.match((await run()).notes[0], /略過/);
  assert.equal((await run({ loanarea: true, since: '2026-07' })).built.length, 3);
  const api = period => async () => ({ status: 200, body: { metrics: [{ metric: 'district_loan_rate', actual_period: period }] } }); calls = 0;
  assert.equal((await run({ api: api('2026Q3') })).built.length, 0); assert.equal(calls, 0); assert.equal((await run({ api: api('2026Q2') })).built.length, 6);
  const bad = await run({ loanarea: true, fetchImpl: async () => new Response('<html>Request Rejected</html>') }); assert.equal(bad.built.length, 0); assert.equal(bad.checks, 3);
});
