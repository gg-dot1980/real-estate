import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openD1, migrate } from './d1-shim.mjs';
import { importBatch, supply } from '../src/store.js';
import { runFetch, backoff } from '../tools/fetch-sources.mjs';
import { NEWCASE_TAIPEI, NEWCASE_NTPC, NEWCASE_LIST, NEWCASE_READ, parseTaipeiReportList, parseTaipeiReport, parseNtpcReportList, parseNtpcReport, caseNumberDate, parseCaseList, buildTaipeiCases, buildNtpcCases, buildCaseList } from '../tools/newcases.mjs';

backoff.ms = 1;
const fx = n => readFileSync(new URL('fixtures/' + n, import.meta.url), 'utf8');
const t115 = fx('taipei-newcase-115q3.txt'), t111 = fx('taipei-newcase-111q1.txt'), n111 = fx('ntpc-newcase-111q3.txt'), n113 = fx('ntpc-newcase-113q2.txt'), pic = fx('ntpc-newcase-113q3.txt');
const at = '2026-12-22T00:00:00Z', hash = 'a'.repeat(64), of = (d, a) => d.rows.find(r => r.area === a).value;

test('Taipei report: districts, city total and total homes', () => {
  const d = parseTaipeiReport(t115, '2026Q3');
  assert.equal(d.total, 23); assert.equal(d.rows.length, 12); assert.equal(of(d, '中正區'), 3); assert.equal(of(d, '內湖區'), 0);
  assert.deepEqual(d.homes, { '2026Q3': { q: 1754, half: 3008, year: 6271 }, '2026Q2': { q: 1254, half: 3523, year: 6491 }, '2025Q3': { q: 1974, half: 4855, year: 9776 } });
  const o = parseTaipeiReport(t111, '2022Q1'); assert.equal(o.total, 31); assert.equal(of(o, '大安區'), 8); assert.equal(o.homes, null); assert.equal(o.published_at, '2022-04-29');
  assert.throws(() => parseTaipeiReport(t115, '2026Q2'), /not found/);
  assert.throws(() => parseTaipeiReport(t115.replace(/(申報備查的預售建案共\s*)23/, '$132'), '2026Q3'), /text says 32/);
  const homes = buildTaipeiCases([{ ...d, url: NEWCASE_TAIPEI, raw_sha256: hash }], { from: '2026Q1', fetched_at: at }).filter(b => b.metric === 'taipei_presale_homes');
  assert.deepEqual(homes.map(b => [b.period, b.rows[0].value]), [['2026Q1', 2269], ['2026Q2', 1254], ['2026Q3', 1754]]); // 2026Q1 follows from the half-year sum
});

test('New Taipei report: both layouts, left-out districts are zero, a picture gives nothing', () => {
  const [p, q] = parseNtpcReport(n111, '2022Q3'), get = (d, a) => d.rows.find(r => r[0] === a).slice(1);
  assert.deepEqual([p.period, p.total, q.total], ['2022Q2', [56, 5597], [58, 7500]]); assert.deepEqual(get(q, '三重區'), [12, 3174]); assert.deepEqual(get(q, '烏來區'), [0, 0]);
  const c = parseNtpcReport(n113, '2024Q2')[1]; assert.deepEqual(c.total, [54, 5847]); assert.deepEqual(get(c, '樹林區'), [3, 79]); // printed total 2 misses the non-residential case
  assert.equal(parseNtpcReport(pic, '2024Q3'), null); assert.deepEqual(NEWCASE_READ['2024Q3']().total, [55, 8524]);
  assert.throws(() => parseNtpcReport(n113, '2024Q1'), /not 2024Q1/);
  assert.throws(() => parseNtpcReport(n113.replace('1,539', '1,593'), '2024Q2'), /add up to 5901, not 5847/);
});

test('report lists', () => {
  const a = (u, t) => `<a href="https://www-ws.gov.taipei/001/${u}.pdf" title="wrong">${t}</a>`;
  assert.deepEqual(parseTaipeiReportList(a('b', '<span>臺北市115年第3季預售建案資訊動態季報</span>') + a('c', '(季報摘要)') + a('a', '&nbsp;臺北市111年第1季預售建案資訊動態季報') + a('d', '臺北市預售屋契約備查動態110年第2季季報')).map(x => [x.period, x.url.at(-5)]), [['2022Q1', 'a'], ['2026Q3', 'b']]);
  const l = parseNtpcReportList('<table><tr><td>111年第4季</td><td><a href="/iland/images/地價科/季報-1-8.pdf">1</a><a href="/iland/images/b.pdf">2</a></td></tr><tr><td>112年第1季</td><td><a href="/iland/images/112Q1.pdf">x</a></td></tr></table>');
  assert.deepEqual(l.map(x => [x.period, x.urls.length]), [['2022Q4', 2], ['2023Q1', 1]]); assert.match(l[0].urls[0], /^https:\/\/i\.land\.ntpc\.gov\.tw\/iland\/images\/%E5/);
});

// Synthetic case list: 101 dated rows, then the awkward ones.
const HEAD = '\uFEFF鄉鎮市區,建案名稱,坐落街道,起造人,層棟戶數,使用分區,主要用途,主要建材,申報備查日期,銷售期間,坐落基地,建照核發日期,建造執照,第1次登記日期,編號\nTOWN,x\n';
const row = (a, homes, date, id = '', name = '甲') => `${a},${name},路1號,某公司,${homes},住宅區,住宅,RC造,${date},自售:無;代銷:1150101~1160101;,段1地號,1140101,114建字第1號,,${id}\n`;
const ID = { d1150924: 'QPPNMLOLRHLGFDA78DG', d1151105: 'QPPNMLPJJILGFDA87CG', d1100705: 'SPRNMLPJPHGGFDA38DG' };
const list = HEAD + row('板橋區', 10, '1100705', ID.d1100705).repeat(101) + row('三重區', 50, '1150801') + row('三重區', 412, '', ID.d1150924) + row('林口區', 30, '') + row('中和區', 7, '1150902', '', '乙,丙').replace('住宅區', '住宅區(第一種,\n特定)') + row('中和區', 99, '1151105', ID.d1151105);

test('case list: unquoted commas and line breaks, and missing dates from the case number', () => {
  assert.equal(caseNumberDate(ID.d1150924), '1150924'); assert.equal(caseNumberDate(ID.d1151105), '1151105'); assert.equal(caseNumberDate(''), null); assert.equal(caseNumberDate('1101209'), null);
  const c = parseCaseList(list); assert.deepEqual([c.cases.length, c.undated, c.filled], [105, 1, 1]);
  const b = buildCaseList(c, { from: '2026Q1', to: '2026Q3', fetched_at: at }); assert.deepEqual(b.map(x => [x.metric, x.period, x.expect.total]), [['ntpc_presale_list_cases', '2026Q3', 3], ['ntpc_presale_list_homes', '2026Q3', 469]]);
  assert.throws(() => parseCaseList(list + row('板橋區', 1, '1100706', ID.d1100705)), /case number says 1100705/);
  assert.throws(() => parseCaseList(list.replace('層棟戶數', '戶數')), /header changed/);
});

test('import and read back: reports and the case list stay separate', async () => {
  const db = openD1(); migrate(db);
  assert.deepEqual((await supply(db)).newcases, {});
  const q = NEWCASE_READ['2024Q3'](), src = { url: 'https://i.land.ntpc.gov.tw/iland/images/x.pdf', raw_sha256: hash, report: '2024Q3' };
  const bs = [...buildTaipeiCases([{ ...parseTaipeiReport(t115, '2026Q3'), url: NEWCASE_TAIPEI, raw_sha256: hash }], { from: '2026Q3', fetched_at: at }), ...buildNtpcCases([{ ...q, ...src }], { from: '2022Q1', fetched_at: at }), ...buildCaseList(parseCaseList(list), { from: '2026Q3', to: '2026Q3', fetched_at: at })];
  assert.equal(bs.length, 6); for (const b of bs) assert.equal((await importBatch(db, b)).status, 'verified');
  const n = (await supply(db)).newcases;
  assert.deepEqual(n.ntpc_presale_homes.periods, ['2024Q3']); assert.deepEqual(n.ntpc_presale_list_homes.periods, ['2026Q3']); assert.equal(n.ntpc_presale_homes.values['淡水區'].all[0], 2265); assert.equal(n.taipei_presale_homes.values['台北市'].all[0], 1754);
});

test('fetch: newest only by default, sources fail one by one, waits for the site', async () => {
  const pages = { [NEWCASE_TAIPEI]: '<a href="https://www-ws.gov.taipei/001/a.pdf">臺北市111年第1季預售建案資訊動態季報</a><a href="https://www-ws.gov.taipei/001/b.pdf">臺北市115年第3季預售建案資訊動態季報</a>',
    [NEWCASE_NTPC]: '<tr><td>111年第3季</td><td><a href="/iland/images/c.pdf">c</a></td></tr>', 'https://www-ws.gov.taipei/001/a.pdf': 'a', 'https://www-ws.gov.taipei/001/b.pdf': 'b', 'https://i.land.ntpc.gov.tw/iland/images/c.pdf': 'c', [NEWCASE_LIST]: 'zip' };
  const texts = { a: t111, b: t115, c: n111 }, run = (o, csv = list) => runFetch({ fetchImpl: async u => pages[u] ? new Response(pages[u]) : new Response('', { status: 404 }), pdfToText: b => texts[b.toString()], unzip: () => ({ 'f_lvr_buildcase.csv': csv }), now: new Date('2026-12-22T09:30:00Z'), sources: ['newcases'], dryRun: true, ...o }).then(r => r.sources.newcases);
  let r = await run({ newcases: true, since: '2022-01' }); assert.equal(r.checks, 0, r.notes.join()); assert.equal(r.built.filter(b => b.metric === 'taipei_presale_cases').length, 2); assert.deepEqual(r.built.filter(b => b.metric === 'ntpc_presale_cases').map(b => b.period), ['2022Q2', '2022Q3']);
  r = await run({ newcases: true }, 'broken'); assert.equal(r.checks, 2); assert.ok(r.built.some(b => b.metric === 'taipei_presale_homes')); assert.ok(!r.built.some(b => b.metric.includes('list')));
  r = await run({}); assert.equal(r.built.length, 0); assert.match(r.notes[0], /略過/);
});
