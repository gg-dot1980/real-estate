import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openD1, migrate } from './d1-shim.mjs';
import { importBatch, mortgage } from '../src/store.js';
import worker from '../src/worker.js';
import { runFetch } from '../tools/fetch-sources.mjs';
import { AFFORD, checkAfford, buildAffordBatches, parseLoanRateCsv, buildLoanRateBatches, findJcicTable, parseJcicOds, buildJcicBatches, parseLoanAmountCsv, parseLoanBalanceCsv, buildFundBatches } from '../tools/mortgage.mjs';

const at = '2026-12-22T00:00:00Z', now = new Date(at);
const csv = '\uFEFF"期間","購屋貸款-金額","購屋貸款-利率","資本支出貸款-金額"\r\n"2026M08","57165","2.321","1"\r\n"2026M09","69783","2.315","1"\r\n"2026M10","72789","2.312","1"\r\n';
const cell = v => `<table:table-cell office:value-type="string"><text:p>${v}</text:p></table:table-cell>`, row = c => `<table:table-row table:style-name="ro1">${c.map(cell).join('')}<table:table-cell table:number-columns-repeated="1013"/></table:table-row>`;
const head = ['期別', '縣市', '樣本數', '平均授信餘額(千元)', '核貸成數(%)-算術平均', '核貸成數(%)-加權平均', '平均貸款利率(%)'];
const ods = (q3 = '71.31') => `<table:table table:name="表四">${row(['表四-房貸統計分析表-縣市別(流量)'])}${row(head)}` + [['2026Q2', '台中市', '1', '1', '70.00', '71.12', '2.44'], ['2026Q2', '台北市', '2,700', '1', '70.00', '69.14', '2.43'], ['2026Q2', '新北市', '7,838', '1', '70.68', '70.31', '2.44'], ['2026Q3', '台北市', '2,880', '1', '70.21', '69.33', '2.46'], ['2026Q3', '新北市', '8,615', '1', '71.46', q3, '2.43']].map(row).join('') + '<table:table-row table:number-rows-repeated="9"><table:table-cell/></table:table-row></table:table>';
const link = "<a title='表四 房貸統計分析表-縣市別(流量).ods(附件下載,另開新視窗)' href='fileRename/fileRename.aspx?dWlkPTIxNyZmaWQ9NTUwJmtpZD0y' target='_blank'>";

test('loan rate csv: header, blanks and missing months are refused', () => {
  assert.deepEqual([...parseLoanRateCsv(csv)], [['2026-08', 2.321], ['2026-09', 2.315], ['2026-10', 2.312]]);
  assert.throws(() => parseLoanRateCsv(csv.replace('"2.315"', '""')), /blank/);
  assert.throws(() => parseLoanRateCsv(csv.replace('購屋貸款-利率', '利率')), /header/);
  assert.throws(() => parseLoanRateCsv(csv.replace(/"2026M09".*\r\n/, '')), /contiguous/);
});

test('jcic ods: weighted ratio, not the plain average; both cities are needed', () => {
  const p = parseJcicOds(ods());
  assert.deepEqual(p.get('2026Q3'), { 台北市: { ltv: 69.33, rate: 2.46, n: 2880 }, 新北市: { ltv: 71.31, rate: 2.43, n: 8615 } });
  assert.throws(() => parseJcicOds(ods('')), /bad ltv/);
  assert.throws(() => parseJcicOds(ods().replace(/<table:table-row[^>]*>(?:(?!<\/table:table-row>).)*8,615.*?<\/table:table-row>/, '')), /incomplete/);
  assert.equal(findJcicTable(link), 'https://www.jcic.org.tw/main_ch/fileRename/fileRename.aspx?dWlkPTIxNyZmaWQ9NTUwJmtpZD0y');
  assert.equal(findJcicTable(link.replace('流量', '存量')), null);
});

test('affordability table: a mistyped figure breaks the quarterly or yearly change', () => {
  checkAfford();
  const bad = structuredClone(AFFORD); bad[12][2]['台北市'][0] = 70.96;
  assert.throws(() => checkAfford(bad), /afford/);
});

test('price-to-income: the 2024 average matches the yearly figure of 國發會', () => {
  // 國發會《都市及區域發展統計彙編》2024 年：臺北市 16.3675、新北市 13.795（四季平均）
  for (const [city, want] of [['台北市', 16.3675], ['新北市', 13.795]]) assert.ok(Math.abs(AFFORD.filter(([p]) => p.startsWith('2024')).reduce((s, [, , v]) => s + v[city][3], 0) / 4 - want) < 0.001);
});

test('import and read back: a rerun adds nothing, districts are refused', async () => {
  const db = openD1(); migrate(db);
  const bs = [...buildAffordBatches({ fetched_at: at }), ...buildLoanRateBatches(parseLoanRateCsv(csv), { from: '2026-09', fetched_at: at }), ...buildJcicBatches(parseJcicOds(ods()), { from: '2026Q2', fetched_at: at })];
  for (const b of bs) assert.equal((await importBatch(db, b)).status, 'verified', b.batch_id);
  for (const b of bs) assert.equal((await importBatch(db, { ...b, fetched_at: '2026-12-23T00:00:00Z' })).idempotent_replay, true);
  const s = (await mortgage(db)).series;
  for (const k of ['housing_loan_burden', 'housing_price_income']) { assert.equal(s[k].periods.length, 21); assert.ok(Object.values(s[k].values).every(v => !v.all.includes(null)), k); }
  assert.deepEqual(s.new_mortgage_ltv.values['新北市'].all, [70.31, 71.31]); assert.deepEqual(s.house_loan_rate.values['全國'].all, [2.315, 2.312]);
  await assert.rejects(importBatch(db, { ...bs[0], batch_id: 'x-district', rows: [{ area: '板橋區', value: 40 }] }), /area_out_of_scope/);
  await assert.rejects(importBatch(db, { ...bs.at(-1), batch_id: 'x-host', source_url: 'https://example.com/' }), /source_url_not_allowed/);
  const r = await (await worker.fetch(new Request('https://h/api/v1/mortgage'), { HOUSING_DB: db })).json(); assert.equal(r.complete, true);
  const empty = openD1(); migrate(empty); assert.equal((await mortgage(empty)).complete, false);
});

test('fetch: sources wait for the new site version; failures write checks, not data', async () => {
  const run = o => runFetch({ now, dryRun: true, fetchImpl: async u => new Response(u.includes('docDetail') ? link : u.includes('fileRename') ? 'PK' : csv), unzip: () => ({ 'content.xml': ods() }), ...o });
  let r = (await run({ sources: ['loan', 'jcic', 'afford'], loan: true, jcic: true, afford: true })).sources;
  assert.equal(r.loan.built.length, 3); assert.equal(r.jcic.built.length, 4); assert.equal(r.afford.built.length, 0); assert.equal(r.jcic.checks + r.loan.checks, 0);
  r = (await run({ sources: ['loan', 'jcic', 'afford'] })).sources; for (const s of Object.values(r)) assert.match(s.notes[0], /略過/);
  r = (await run({ sources: ['loan', 'jcic'], loan: true, jcic: true, fetchImpl: async () => new Response('<html>Request Rejected</html>') })).sources;
  assert.equal(r.loan.built.length + r.jcic.built.length, 0); assert.equal(r.loan.checks, 1); assert.equal(r.jcic.checks, 2);
});

// EF99M01.csv, only the columns that are read plus one that is not. Real figures; the source starts with months marked "-".
const balance = (b = '3459868') => '\uFEFF"期間","消費者貸款-小計-原始值","消費者貸款-購置住宅貸款-原始值","消費者貸款-購置住宅貸款-年增率","建築貸款-原始值","建築貸款-年增率"\r\n"2025M09","-","-","-","-","-"\r\n'
  + [['2025M10', 13403044, 11486471, '-', b, '-'], ['2025M11', 13460797, 11529219, '-', 3463402, '-'], ['2025M12', 13531340, 11577852, '-', 3447486, '-'], ['2026M01', 13576342, 11617228, '-', 3464572, '-'], ['2026M02', 13578649, 11627795, '-', 3484072, '-'], ['2026M03', 13640637, 11674196, '-', 3472854, '-'],
    ['2026M04', 13705419, 11721568, '-', 3457722, '-'], ['2026M05', 13769498, 11759069, '-', 3456915, '-'], ['2026M06', 13843306, 11812652, '-', 3437906, '-'], ['2026M07', 13945193, 11889578, '-', 3430030, '-'], ['2026M08', 14016204, 11946435, '-', 3416181, '-'], ['2026M09', 14032891, 12023429, '-', 3397229, '-'], ['2026M10', 14121085, 12094739, '5.29552', 3374780, '-2.45928']].map(r => r.map(c => `"${c}"`).join(',') + '\r\n').join('');

test('loan balances: leading blanks skipped, yearly growth checked against the source', () => {
  const p = parseLoanBalanceCsv(balance());
  assert.equal([...p.keys()][0], '2025-10'); assert.deepEqual(p.get('2026-10'), { house_loan_balance: 12094739, construction_loan_balance: 3374780 });
  assert.throws(() => parseLoanBalanceCsv(balance('3459686')), /yearly growth/);
  assert.throws(() => parseLoanBalanceCsv(balance().replace('"3397229"', '"-"')), /blank/);
  assert.throws(() => parseLoanBalanceCsv(balance().replace('建築貸款-原始值', '建築')), /header/);
  assert.deepEqual(parseLoanAmountCsv(csv).get('2026-10'), { house_loan_amount: 72789 });
});

test('funds: import, read back, and one failing file does not stop the other', async () => {
  const db = openD1(); migrate(db);
  const all = [...buildFundBatches(parseLoanBalanceCsv(balance()), { from: '0', fetched_at: at }), ...buildFundBatches(parseLoanAmountCsv(csv), { from: '0', fetched_at: at })];
  assert.equal(all.length, 29);
  for (const b of all) assert.equal((await importBatch(db, b)).status, 'verified', b.batch_id);
  assert.equal((await importBatch(db, { ...all[0], fetched_at: '2026-12-23T00:00:00Z' })).idempotent_replay, true);
  const s = (await mortgage(db)).series; assert.equal(s.construction_loan_balance.values['全國'].all.at(-1), 3374780); assert.equal(s.house_loan_amount.unit, '百萬元');
  const run = o => runFetch({ now, dryRun: true, sources: ['funds'], fetchImpl: async u => new Response(u.includes('EF99') ? '<html>Request Rejected</html>' : csv), ...o });
  let r = (await run({ funds: true })).sources.funds; assert.equal(r.built.length, 3); assert.equal(r.checks, 2);
  r = (await run()).sources.funds; assert.equal(r.built.length, 0); assert.match(r.notes[0], /略過/);
});
