import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openD1, migrate } from './d1-shim.mjs';
import { importBatch, mortgage } from '../src/store.js';
import worker from '../src/worker.js';
import { runFetch } from '../tools/fetch-sources.mjs';
import { AFFORD, checkAfford, buildAffordBatches, buildDerivedRatioBatches, deriveIncomeRatio, parseLoanRateCsv, buildLoanRateBatches, findJcicTable, parseJcicOds, buildJcicBatches } from '../tools/mortgage.mjs';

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

test('derived price-to-income stays within 0.05 of every published value and is marked proxy', () => {
  for (const [p, , v] of AFFORD) for (const r of Object.values(v)) if (r[3] != null) assert.ok(Math.abs(deriveIncomeRatio(r[0], p) - r[3]) < 0.05, p);
  const d = buildDerivedRatioBatches({ fetched_at: at });
  assert.equal(d.length, 11); assert.equal(d[0].period, '2022Q4'); assert.ok(d.every(b => b.quality === 'proxy'));
  // 國發會《都市及區域發展統計彙編》2024 年：臺北市 16.3675、新北市 13.795（四季平均）
  for (const [city, want] of [['台北市', 16.3675], ['新北市', 13.795]]) { const v = d.filter(b => b.period.startsWith('2024')).map(b => b.rows.find(r => r.area === city).value); assert.equal(v.length, 4); assert.ok(Math.abs(v.reduce((a, b) => a + b) / 4 - want) < 0.03); }
});

test('2025Q3 official changes confirm the derived 2024Q3 and 2025Q2 ratios', () => {
  const v = AFFORD.find(([p]) => p === '2025Q3')[2], d = Object.fromEntries(buildDerivedRatioBatches({ fetched_at: at }).map(b => [b.period, Object.fromEntries(b.rows.map(r => [r.area, r.value]))]));
  for (const [a, r] of Object.entries(v)) { assert.ok(Math.abs(r[3] - r[4] - d['2025Q2'][a]) < 0.02, a); assert.ok(Math.abs(r[3] - r[5] - d['2024Q3'][a]) < 0.02, a); }
});

test('import and read back: proxy periods are listed, a rerun adds nothing, districts are refused', async () => {
  const db = openD1(); migrate(db);
  const bs = [...buildAffordBatches({ fetched_at: at }), ...buildDerivedRatioBatches({ fetched_at: at }), ...buildLoanRateBatches(parseLoanRateCsv(csv), { from: '2026-09', fetched_at: at }), ...buildJcicBatches(parseJcicOds(ods()), { from: '2026Q2', fetched_at: at })];
  for (const b of bs) assert.equal((await importBatch(db, b)).status, 'verified', b.batch_id);
  for (const b of bs) assert.equal((await importBatch(db, { ...b, fetched_at: '2026-12-23T00:00:00Z' })).idempotent_replay, true);
  const s = (await mortgage(db)).series;
  assert.deepEqual([s.housing_price_income.proxy[0], s.housing_price_income.proxy.at(-1), s.housing_price_income.periods.at(-1)], ['2022Q4', '2025Q2', '2025Q3']); assert.equal(s.housing_loan_burden.proxy, undefined);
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
