// 房屋稅使用類別 (house_tax_*, home_tax_kind_*): parser on the CSV and the three PDF layouts, import, API, fetch pass. Real figures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openD1, migrate } from './d1-shim.mjs';
import { importBatch } from '../src/store.js';
import worker from '../src/worker.js';
import { HOUSE_TAX_FILES, HOUSE_TAX_LIST, parseHouseTax, buildHouseTaxBatches, findHouseTaxBooks, findHouseTaxPdf } from '../tools/housetax.mjs';
import { runFetch } from '../tools/fetch-sources.mjs';

const at = '2026-12-24T06:00:00Z';
const c2015 = `統計年度（民國年）,縣市別,合計_戶數（統計數值）,合計_佔總計百分比,住家_自住或公益出租用_戶數（統計數值）
104,總計,10081856,100,6440179,63.88,618035,6.13,725261,7.19,39925,0.4,14367,0.14,267840,2.66,1976249,19.6,329444,3.27
104,新北市,1783849,17.69,1259627,70.61,132415,7.42,155356,8.71,4183,0.23,2612,0.15,49239,2.76,180417,10.11,34188,1.92
104,臺北市,1146152,11.37,720952,62.9,79178,6.91,151279,13.2,414,0.04,4498,0.39,44062,3.84,145769,12.72,33473,2.92
`;
const heads = (year, use, homes, tail) => `      ${year}年度房屋稅使用類別${use}統計表\n   ${homes}   ${tail}\n`;
const a2017 = heads('106', '稅額', '自住或公益出租用  非自住用', '營業用  營業用減半  非住家非營業用').replace('年度', ' 年度臺閩地區') + `總計  74,329,890  100.00  28,569,238  38.44%
 新北市  11,241,441  15.12  5,349,428  47.59%  1,055,170  9.39  3,355,372  29.85  152,869  1.36  117,086  1.04  1,211,516  10.78
 臺北市  15,300,759  20.58  3,637,936  23.78%  2,100,356  13.73  7,655,952  50.04  33,176  0.22  181,943  1.19  1,691,396  11.05
`;
const c2024 = heads(113, '件數', '自住用  公益出租用  非自住用', '營業  營業減半  非住家非營業用  免稅') + `      新北市
  New Taipei City         1,996,337          17.78        1,315,100           65.88             34,694            1.74          135,880           6.80          173,806           8.71                 3,887         0.19            4,371         0.22         51,147        2.56      277,452       13.90       296,457           14.85
      臺北市
     Taipei City          1,223,598          10.90            678,814          55.48             10,662            0.87            93,698          7.66          168,405          13.76                   755         0.06            6,827         0.56         44,698        3.65      219,739       17.96       203,083           16.60
`;
const homes25 = '全國單一自住用  自住用(3戶以內)  公益出租用  出租申報所得達租金標準或繼承  房屋2年以內  待銷售房屋超過2年  其他非自住住家用_起造人以外  不計入全國總持有應稅房屋戶數';
const c2025 = heads(114, '件數', homes25, '營業  營業減半  非住家非營業用  免稅') + `  新北市
  New Taipei City  2,044,013  17.67  555,043  27.16  634,076  31.03  48,898  2.39  22,957  1.12  5,888  0.29  1,142  0.06  214,787  10.51  29,694  1.45  175,881  8.60  3,933  0.19  4,547  0.22  46,244  2.26  300,923  14.72  305,817  14.96
  臺北市
  Taipei City  1,240,888  10.73  225,806  18.20  401,099  32.31  12,512  1.01  19,778  1.59  2,928  0.24  507  0.04  110,448  8.90  17,380  1.40  169,094  13.63  860  0.07  7,410  0.60  45,042  3.63  228,024  18.38  205,684  16.58
`;
const a2025 = heads(114, '稅額', homes25, '營業用  營業用減半  非住家非營業用') + `  新北市
  New Taipei City  16,072,343  16.19  2,193,558  13.65  3,909,027  24.32  185,664  1.16  103,344  0.64  112,860  0.70  116,548  0.73  2,910,633  18.11  209,204  1.30  4,411,012  27.44  232,973  1.45  163,883  1.02  1,523,637  9.48
  臺北市
  Taipei City  19,100,466  19.24  560,382  2.93  3,175,693  16.63  23,186  0.12  105,363  0.55  85,852  0.45  218,220  1.14  3,204,469  16.78  122,910  0.64  8,852,874  46.35  164,444  0.86  291,596  1.53  2,295,477  12.02
`;

test('parse: CSV and each PDF layout, home categories joined the same way', () => {
  assert.deepEqual(parseHouseTax(c2015, 2015, 'cases')['台北市'], { groups: [720952, 79178, 151279, 414, 4498, 44062, 145769], kinds: null });
  assert.deepEqual(parseHouseTax(a2017, 2017, 'amount')['新北市'].groups, [5349428, 1055170, 3355372, 152869, 117086, 1211516]);
  assert.deepEqual(parseHouseTax(c2024, 2024, 'cases')['台北市'].groups, [689476, 93698, 168405, 755, 6827, 44698, 219739]); // 自住 + 公益出租
  const v = parseHouseTax(c2025, 2025, 'cases'); assert.deepEqual(v['台北市'], { groups: [639417, 151041, 169094, 860, 7410, 45042, 228024], kinds: [225806, 401099, 12512, 19778, 2928, 507, 110448, 17380] });
  assert.deepEqual(v['新北市'].groups.slice(0, 2), [1238017, 274468]);
  assert.deepEqual(parseHouseTax(a2025, 2025, 'amount')['台北市'].groups.slice(0, 2), [3759261, 3736814]);
});
test('parse: wrong year, wrong table, a missing column, bad sums and moved columns are refused', () => {
  assert.throws(() => parseHouseTax(c2024, 2023, 'cases'), /not the 2023 cases/); assert.throws(() => parseHouseTax(c2024, 2024, 'amount'), /not the 2024 amount/); assert.throws(() => parseHouseTax(c2015, 2015, 'amount'), /not the 2015 amount/);
  assert.throws(() => parseHouseTax(c2025.replace('公益出租用', ''), 2025, 'cases'), /column 公益出租用 not found/);
  assert.throws(() => parseHouseTax(c2025.replace('225,806', '225,807'), 2025, 'cases'), /台北市 categories add up/);
  assert.throws(() => parseHouseTax(c2025.replace('225,806  18.20  401,099', '401,099  18.20  225,806'), 2025, 'cases'), /share 1 does not match/);
  assert.throws(() => parseHouseTax(c2025.replace('  507  0.04', ''), 2025, 'cases'), /台北市 categories add up/);
});
test('import and API: housetax comes with the income data, and alone; both tables are needed', async () => {
  const db = openD1(), meta = { source_url: HOUSE_TAX_FILES[2025].cases.page, fetched_at: at }; migrate(db);
  const read = async () => (await worker.fetch(new Request('https://h/api/v1/income'), { HOUSING_DB: db })).json(), put = async l => { for (const b of l) { const r = await importBatch(db, b); assert.equal(r.status, 'verified', JSON.stringify(r)); } };
  await put([...buildHouseTaxBatches('2024', 'cases', parseHouseTax(c2024, 2024, 'cases'), meta), ...buildHouseTaxBatches('2025', 'cases', parseHouseTax(c2025, 2025, 'cases'), meta)]);
  assert.equal((await read()).housetax, null);
  await put(buildHouseTaxBatches('2025', 'amount', parseHouseTax(a2025, 2025, 'amount'), meta));
  const d = await read(), h = d.housetax; assert.equal(d.complete, true); assert.equal(d.survey, null); assert.deepEqual(h.cases.periods, ['2024', '2025']); assert.deepEqual(h.cases.values['台北市'].other, [93698, 151041]);
  assert.deepEqual(h.amount.periods, ['2025']); assert.deepEqual(h.kinds.cases.values['新北市'].rented, [22957]); assert.deepEqual(h.kinds.amount.values['台北市'].unsold, [218220]); assert.equal(h.cases.source_url, HOUSE_TAX_FILES[2025].cases.page);
});
test('fetch: missing years only, table by table; a newer book is found on the list page; off until the site lists the metric', async () => {
  const list = `<a href="https://www.fia.gov.tw/singlehtml/43?cntId=abc123"   title='115年財稅資訊地方稅統計表'></a><a href="/singlehtml/43?cntId=old"  title='114年財稅資訊地方稅統計表'></a>`;
  const page = `<a href="/download/n19" title="下載：表19_房屋稅使用類別稅額統計表_中英.pdf"></a><a href="/download/x22" title="下載：表22_房屋稅使用類別件數統計表_中英.csv"></a><a href="/download/n22" title="下載：表22_房屋稅使用類別件數統計表_中英.pdf"></a>`;
  assert.deepEqual(findHouseTaxBooks(list, '2025'), [['2026', 'abc123']]); assert.equal(findHouseTaxPdf(page, 'cases'), 'https://www.fia.gov.tw/download/n22'); assert.throws(() => findHouseTaxPdf('', 'amount'), /no amount PDF/);
  const F = HOUSE_TAX_FILES[2025], docs = { [HOUSE_TAX_LIST]: list, 'https://www.fia.gov.tw/singlehtml/43?cntId=abc123': page, 'https://www.fia.gov.tw/download/n22': c2025.replace('114年度', '115年度'), 'https://www.fia.gov.tw/download/n19': a2025.replace('114年度', '115年度'), [F.cases.url]: c2025, [F.amount.url]: a2025 };
  const run = o => runFetch({ fetchImpl: async u => new Response(docs[u] ?? null, { status: docs[u] ? 200 : 404 }), pdfToText: b => b.toString('utf8'), now: new Date(at), sources: ['housetax'], dryRun: true, ...o }).then(r => r.sources.housetax);
  const site = m => async () => ({ status: 200, body: { metrics: Object.entries(m).map(([metric, actual_period]) => ({ metric, actual_period })) } }), names = r => r.built.map(b => `${b.metric} ${b.period}`);
  let r = await run({ housetax: true, since: '2024-01' }); assert.equal(r.built.length, 8); assert.equal(r.checks, 2); // 2024 is not served here
  r = await run({ api: site({ house_tax_cases: '2026', house_tax_amount: '2025', home_tax_kind_cases: '2026', home_tax_kind_amount: '2025' }) }); assert.deepEqual(names(r), ['house_tax_amount 2026', 'home_tax_kind_amount 2026']);
  delete docs[HOUSE_TAX_LIST]; r = await run({ api: site({ house_tax_cases: '2025', house_tax_amount: '2025', home_tax_kind_cases: '2025', home_tax_kind_amount: '2025' }) }); assert.deepEqual([r.built.length, r.checks], [0, 0]); assert.match(r.notes.join(), /名單讀取失敗.*沒有新的年度/);
  assert.match((await run({})).notes[0], /略過/);
});
