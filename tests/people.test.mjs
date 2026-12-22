import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch } from '../src/store.js';
import { TAIPEI_DISTRICTS, NTPC_DISTRICTS } from '../src/registry.js';
import { runFetch, backoff } from '../tools/fetch-sources.mjs';
import { finalize } from '../tools/sources.mjs';
import { parseDataset, parsePeople, parseMoves, parseCheck, assertCity, buildPeopleBatches, buildMovesBatch } from '../tools/people.mjs';
import { parseSurveyList, findSurveyTable, parseSurvey, buildSurveyBatch, parseTax, buildTaxBatch, parseJobless, buildJoblessBatch } from '../tools/income.mjs';

backoff.ms = 1;
const at = '2026-12-22T00:00:00Z', all = [...TAIPEI_DISTRICTS, ...NTPC_DISTRICTS], full = a => (TAIPEI_DISTRICTS.includes(a) ? '臺北市' : '新北市') + a;
const survey = gunzipSync(readFileSync(new URL('fixtures/dgbas-survey-114.xls.gz', import.meta.url)));
const roc = p => `${+p.slice(0, 4) - 1911}${p.slice(5)}`;
// One person of each sex at every age per village, two villages per district: 202 people, 30 young, 100 work, 72 old.
const ageHead = old => Array.from({ length: 101 }, (_, i) => ['m', 'f'].map(s => old ? `people_age_${String(i).padStart(3, '0')}${i === 100 ? 'up' : ''}_${s}` : `${i}歲${i === 100 ? '以上' : ''}-${s === 'm' ? '男' : '女'}`)).flat();
const peopleCsv = (p, { house = 90, old = false, skip } = {}) => '\uFEFF' + [[...(old ? ['statistic_yyymm', 'site_id', 'village', 'household_no', 'people_total', 'people_total_m', 'people_total_f'] : ['統計年月', '區域別代碼', '區域別', '村里', '戶數', '人口數', '人口數-男', '人口數-女']), ...ageHead(old)],
  ...['高雄市左營區', ...all.filter(a => a !== skip).map(full)].flatMap(a => ['甲里', '乙里'].map(v => [roc(p), ...(old ? [] : ['1']), a, v, house, 202, 101, 101, ...Array(202).fill(1)]))].map(r => r.join(',')).join('\r\n');
const movesCsv = p => ['統計年月,區域別代碼,區域別,村里名稱,遷入人數_合計_男,遷入人數_合計_女,遷出人數_合計_男,遷出人數_合計_女', ...all.map(a => `${roc(p)},1,${full(a)},甲里,3,4,2,1`)].join('\n');
const rows = (ps, f) => ps.flatMap(p => [['新北市', 29], ['臺北市', 12]].map(([c, n]) => `"${+p.slice(0, 4) - 1911}年 ${+p.slice(5)}月/ ${c}",${f(n)}`));
const official = { c0110101: ps => ['"土地面積、戶數與人口數","土地面積(平方公里)","人口數(人)","人口密度(人/平方公里)","戶數(戶)","戶量(人/戶)"', ...rows(ps, n => `1.5,${404 * n},2,${180 * n},2.2`)].join('\n'),
  c0110201: ps => ['"人口數","人口數","幼年人口(0-14歲)","工作年齡人口(15-64歲)","老年人口(65歲以上)"', ...rows(ps, n => [404, 60, 200, 144].map(x => x * n))].join('\n'),
  c0130101: ps => ['"遷入遷出人數","遷入人數","自外國","遷出人數"', ...rows(ps, n => [7 * n, '-', 3 * n])].join('\n') };
const list = (names) => JSON.stringify({ result: { distribution: names.map(([d, u]) => ({ resourceDescription: d, resourceDownloadUrl: u })) } });
const url = x => 'https://opdadm.moi.gov.tw/api/' + x;
const taxCsv = (k = 1) => ['"\uFEFF縣市別","村里","納稅單位(戶)","綜合所得總額","平均數","中位數","第一分位數"', '"臺中市大安區","合計","1","1","1","1","1"', ...all.flatMap(a => [`"${full(a)}","甲里","60","60000","1000","${500 * k}","1"`, `"${full(a)}","其他","40","40000","1000","${500 * k}","1"`, `"${full(a)}","合計","100","100001","1000","${500 * k}","1"`])].join('\r\n');
const joblessXml = '<縣市別失業率><年月別_Year_and_month>2026</年月別_Year_and_month><臺灣地區_Taiwan_Area_百分比 /></縣市別失業率>' + [['2025July-Dec.', 3.4], ['2026Jan.-June', 3.3]].map(([p, v]) => `<縣市別失業率><年月別_Year_and_month>${p}</年月別_Year_and_month><臺灣地區_Taiwan_Area_百分比>${v}</臺灣地區_Taiwan_Area_百分比><新北市_New_Taipei_City_百分比>\n ${v}\n</新北市_New_Taipei_City_百分比><臺北市_Taipei_City_百分比>${v}</臺北市_Taipei_City_百分比></縣市別失業率>`).join('');

test('villages: both layouts add up to 41 districts, other cities are left out, bad files are refused', () => {
  for (const old of [false, true]) { const v = parsePeople(peopleCsv('2026-11', { old }), '2026-11'); assert.equal(Object.keys(v).length, 41); assert.deepEqual(v['板橋區'], { households: 180, young: 60, work: 200, old: 144 }); }
  assert.deepEqual(parseMoves(movesCsv('2026-11'), '2026-11')['大安區'], { in: 7, out: 3 });
  assert.throws(() => parsePeople(peopleCsv('2026-10'), '2026-11'), /not 11511/);
  assert.throws(() => parsePeople(peopleCsv('2026-11', { skip: '平溪區' }), '2026-11'), /40 districts/);
  assert.throws(() => parsePeople(peopleCsv('2026-11').replace(/(新北市板橋區,甲里,90),202/, '$1,203'), '2026-11'), /do not add up/);
  const check = parseCheck(official.c0110101(['2026-11']), 'households'), v = parsePeople(peopleCsv('2026-11'), '2026-11');
  assert.deepEqual(check.get('2026-11')['台北市'], { households: 180 * 12 }); assertCity(v, check.get('2026-11'), '2026-11');
  v['板橋區'].households++; assert.throws(() => assertCity(v, check.get('2026-11'), '2026-11'), /新北市 households/);
  assert.deepEqual([...parseDataset(list([['10702村里', url(1)], ['107年1月村里', url(2)], ['11511-村里', url(3)], ['村里', url(4)], ['11512', 'https://x.tw/']])).keys()], ['2018-02', '2018-01', '2026-11']);
});

test('income: the survey table ties out, tax districts equal their villages, half years only', () => {
  const s = parseSurvey(survey, '2025');
  assert.deepEqual([s.median['台北市'], s.median['新北市'], s.median['全國'], s.mean['台北市']].map(Math.round), [1364172, 1109492, 1017802, 1554620]);
  assert.throws(() => parseSurvey(survey, '2024'), /民國114年/);
  assert.deepEqual([...parseSurveyList('<a href="News_Content.aspx?n=3908&s=236588" title="114年">').entries()], [['2025', '236588']]);
  assert.equal(findSurveyTable('<a href="https://ws.dgbas.gov.tw/001/x/236588/49.xls">'), 'https://ws.dgbas.gov.tw/001/x/236588/49.xls');
  assert.deepEqual(parseTax(taxCsv())['大安區'], { units: 100, sum: 100001, mean: 1000, median: 500 });
  assert.throws(() => parseTax(taxCsv().replace('"臺北市大安區","甲里","60"', '"臺北市大安區","甲里","61"')), /大安區 villages/);
  assert.deepEqual([...parseJobless(joblessXml).entries()], [['2025H2', { 全國: 3.4, 新北市: 3.4, 台北市: 3.4 }], ['2026H1', { 全國: 3.3, 新北市: 3.3, 台北市: 3.3 }]]);
});

const months = (a, n) => Array.from({ length: n }, (_, i) => { const t = +a.slice(0, 4) * 12 + +a.slice(5) - 1 + i; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; });
test('import and API: per-1,000 rates, net moves, a missing month stays null, price years need twelve months', async () => {
  const db = openD1(); migrate(db);
  const base = parsePeople(peopleCsv('2026-11'), '2026-11'), mv = parseMoves(movesCsv('2026-11'), '2026-11'), meta = { file: url(1), raw_sha256: 'a'.repeat(64), published_at: null, fetched_at: at }, put = async b => { const r = await importBatch(db, b); assert.equal(r.status, 'verified', JSON.stringify(r)); };
  for (const p of months('2024-12', 24)) { for (const b of buildPeopleBatches(p, base, 77132, meta)) await put(b); if (p !== '2025-06') await put(buildMovesBatch(p, mv, 77144, meta)); }
  const mk = (metric, source_id, period, source_url, areas, r) => finalize({ metric, source_id, period, source_url, quality: 'official', fetched_at: at, ...(areas ? { expect: { areas, total: r.reduce((s, x) => s + x.value, 0) } } : {}), rows: r }), lvr = 'https://plvr.land.moi.gov.tw/DownloadOpenData';
  for (const p of months('2025-01', 12)) await put(mk('building_transfers', 'ntpc-land', p, 'https://i.land.ntpc.gov.tw/x', 29, NTPC_DISTRICTS.map(area => ({ area, value: 3 }))));
  await put(mk('taipei_building_transfers', 'taipei-land', '2025', 'https://land.gov.taipei/x', 12, TAIPEI_DISTRICTS.map(area => ({ area, value: 9 }))));
  for (const p of months('2025-01', 20)) {
    await put(mk('home_sales', 'moi-lvr', p, lvr, 41, all.flatMap(area => ['presale', 'new', 'existing'].map(segment => ({ area, segment, value: 3 })))));
    await put(mk('home_unit_price', 'moi-lvr', p, lvr, null, [{ area: '台北市', segment: 'existing', value: p === '2025-01' ? 100 : 50, sample: p === '2025-01' ? 11 : 1 }]));
  }
  await put(buildSurveyBatch('2025', parseSurvey(survey, '2025'), { source_url: 'https://www.stat.gov.tw/News_Content.aspx?n=3908&s=236588', fetched_at: at }));
  await put(buildTaxBatch('2023', parseTax(taxCsv()), { fetched_at: at })); for (const [p, v] of parseJobless(joblessXml)) await put(buildJoblessBatch(p, v, { fetched_at: at }));
  const read = async p => (await worker.fetch(new Request('https://h/api/v1/' + p), { HOUSING_DB: db })).json(), r = await read('people');
  assert.equal(r.complete, true); assert.deepEqual(r.points, ['2024-12', '2025-12', '2026-11']); assert.equal(r.cities['新北市'].households[0], 180 * 29); assert.equal(r.cities['台北市'].in[6], null);
  assert.deepEqual(r.years, ['2025']); assert.equal(r.districts['板橋區'].net[0], null); assert.deepEqual(r.districts['板橋區'].recent, { in: 84, out: 36 });
  assert.deepEqual(r.sales.transfers['2025']['板橋區'], [36, 180, 200]); assert.deepEqual(r.sales.transfers['2025']['台北市'], [108, 2160, 50]);
  assert.deepEqual([r.sales.deals.from, r.sales.deals.to, r.sales.deals.now['大安區'], r.sales.deals.before], ['2025-09', '2026-08', [36, 180, 200], null]);
  const e = await read('income'); assert.deepEqual(e.price, { years: ['2025'], values: { 台北市: [75] }, deals: { 台北市: [22] } });
  assert.equal(e.survey.values['新北市'].median[0], 1109492); assert.equal(e.tax.values['大安區'].median[0], 500); assert.deepEqual(e.jobless.periods, ['2025H2', '2026H1']);
  const none = openD1(); migrate(none); for (const p of ['people', 'income']) assert.equal((await (await worker.fetch(new Request('https://h/api/v1/' + p), { HOUSING_DB: none })).json()).complete, false);
  await assert.rejects(importBatch(db, { ...buildTaxBatch('2023', parseTax(taxCsv()), { fetched_at: at }), batch_id: 'x-1', rows: [{ area: '台北市', segment: 'median', value: 1 }] }), /area_out_of_scope/);
});

test('fetch: finds files through the dataset list, refuses a month that differs from the city figures, waits for the site', async () => {
  const now = new Date('2026-12-22T09:30:00Z'), ps = ['2026-10', '2026-11'], tax = 'https://www.fia.gov.tw/WEB/112_165-9.csv', xml = 'https://ws.dgbas.gov.tw/a/mp0101a10.xml', xls = 'https://ws.dgbas.gov.tw/a/49.xls';
  const web = house => async u => {
    const f = Object.keys(official).find(k => u.includes(k));
    const body = f ? official[f](ps) : u.endsWith('/77132') ? list([['11510-村里', url('p10')], ['11511-村里', url('p11')]]) : u.endsWith('/77144') ? list([['11510-遷入', url('m10')]]) : u === url('p10') ? peopleCsv('2026-10') : u === url('p11') ? peopleCsv('2026-11', { house }) : u === url('m10') ? movesCsv('2026-10')
      : u.endsWith('/103066') ? list([['112年度綜稅', tax]]) : u === tax ? taxCsv() : u.endsWith('/6640') ? list([['失業率', xml]]) : u === xml ? joblessXml : u.includes('News.aspx') ? '<a href="News_Content.aspx?n=3908&amp;s=9" title="114年">' : u.includes('News_Content') ? `<a href="${xls}">` : u === xls ? survey : null;
    return new Response(body, { status: body == null ? 404 : 200 });
  };
  let r = await runFetch({ fetchImpl: web(90), now, sources: ['people'], people: true, since: '2026-10', dryRun: true });
  assert.equal(r.sources.people.built.length, 5); assert.equal(r.sources.people.checks, 1); // the November moves are overdue
  r = await runFetch({ fetchImpl: web(91), now, sources: ['people'], people: true, since: '2026-10', dryRun: true });
  assert.equal(r.sources.people.built.length, 3); assert.match(r.sources.people.notes.join(), /2026-11 人口家戶：fetch_or_parse_failed: people: 2026-11 .* households/);
  r = await runFetch({ fetchImpl: web(90), now, sources: ['survey', 'tax', 'jobless'], survey: true, tax: true, jobless: true, since: '2001-01', dryRun: true });
  assert.deepEqual(['survey', 'tax', 'jobless'].map(k => [r.sources[k].built.length, r.sources[k].checks]), [[1, 0], [1, 0], [2, 0]]);
  r = await runFetch({ fetchImpl: async () => new Response('', { status: 503 }), now, sources: ['people', 'survey'], people: true, survey: true, dryRun: true });
  assert.deepEqual([r.sources.people.built.length, r.sources.people.checks, r.sources.survey.checks], [0, 3, 1]);
  r = await runFetch({ fetchImpl: web(90), now, sources: ['people', 'tax'], dryRun: true }); assert.match(r.sources.people.notes[0], /略過/); assert.match(r.sources.tax.notes[0], /略過/);
});
