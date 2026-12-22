import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch, priceIndex } from '../src/store.js';
import { runFetch, backoff } from '../tools/fetch-sources.mjs';
import { TAIPEI_LIST, TAIPEI_ITEM } from '../tools/sources.mjs';
import { parseTaipeiTables, parseTaipeiQuarterReport, parseQuarterList, parseNtpcIndexCsv, decodeCsv, NTPC_INDEX_CSV, TAIPEI_ANNEX, TAIPEI_QUARTER_LIST } from '../tools/price-index.mjs';

backoff.ms = 1;
const fx = n => readFileSync(new URL('fixtures/' + n, import.meta.url)), txt = n => fx(n).toString('utf8');
const month = txt('taipei-index-month-202609.txt'), annex = txt('taipei-index-quarter-2023Q4.txt'), report = txt('taipei-quarter-2026Q2.txt'), chart = n => fx(`ntpc-index-${n}.csv`);

test('taipei monthly table: four series from 2012-08, checked against the printed change', () => {
  const t = parseTaipeiTables(month, 'month');
  assert.deepEqual([...t].map(([n, l]) => [n, l.length, l[0][1], ...l.at(-1)]), [['全市', 170, 91.69, '2026-09', 130.17], ['大樓', 170, 83.61, '2026-09', 143.36], ['公寓', 170, 98.93, '2026-09', 112.59], ['小宅', 170, 82.81, '2026-09', 129.63]]);
  assert.throws(() => parseTaipeiTables(month.replace('126.81', '162.81'), 'month'), /printed change/);
  assert.throws(() => parseTaipeiTables(month.split('\n').filter(l => !/115\/0[89]\s+1(44|43)/.test(l)).join('\n'), 'month'), /missing or short/);
  assert.throws(() => parseTaipeiTables('', 'month'), /missing|undefined/);
});

test('taipei quarters: annex to 2023Q4 and the newest report with its two comparison columns', () => {
  const t = parseTaipeiTables(annex, 'quarter');
  assert.equal(t.size, 13); assert.deepEqual(t.get('大安區').at(-1), ['2023Q4', 119.54]); assert.deepEqual(t.get('全市')[0], ['2012Q3', 95.39]);
  const r = parseTaipeiQuarterReport(report);
  assert.deepEqual(r.map(([p, v]) => [p, v.get('全市'), v.get('信義區')]), [['2026Q2', 130.42, 123.05], ['2026Q1', 127.16, 122.34], ['2025Q2', 128.08, 123.17]]);
  assert.throws(() => parseTaipeiQuarterReport(report.replace('135.51', '153.51')), /printed change/);
  assert.throws(() => parseTaipeiQuarterReport(report.replace(/^.*大同區.*$/m, '')), /12 of 13/);
});

test('new taipei csv: both encodings, two decimals, and a changed base year is refused', () => {
  const c = decodeCsv(chart(1)), v = parseNtpcIndexCsv(c, 1);
  assert.equal(v.size, 167); assert.deepEqual(v.get('2026-06'), [101.09, 103.17, 99.29]);
  assert.equal(parseNtpcIndexCsv(decodeCsv(chart(2)), 2).get('2025-10')[6], 100.85);
  assert.throws(() => parseNtpcIndexCsv(c, 2), /unexpected columns/);
  assert.throws(() => parseNtpcIndexCsv(c.replace(/^114M.*$/gm, l => l.split(',').map((x, i) => i ? +x * 1.3 : x).join()), 1), /base may have changed/);
  assert.throws(() => parseNtpcIndexCsv(c.replace(/^113M05.*\r?\n/m, ''), 1), /113|2024-06 follows/);
});

const S1 = 'A'.repeat(16), S2 = 'B'.repeat(16), www = n => `https://www-ws.gov.taipei/${n}`, cite = (n, t) => `<a href="${www(n)}" data-title="${t}">`;
const pages = { [TAIPEI_LIST]: `<a href="News_Content.aspx?n=1&s=${S1}" title="115年9月臺北市房市交易量減少"></a><a href="News_Content.aspx?n=1&s=${S2}" title="臺北市115Q2不動產市場動態分析"></a>`,
  [TAIPEI_ITEM(S1)]: cite('m.pdf', '臺北市115年12月動態月報'), [TAIPEI_ITEM(S2)]: '發稿日期：115年11月11日' + cite('q.pdf', '115年第2季臺北市不動產市場動態季報'), [TAIPEI_QUARTER_LIST]: `<a href="${www('old.pdf')}"><a href="${www('rent.pdf')}">` };
const files = { [www('m.pdf')]: month, [www('q.pdf')]: report, [TAIPEI_ANNEX]: annex, [www('rent.pdf')]: '租金', [www('old.pdf')]: report };
for (let n = 1; n < 6; n++) files[NTPC_INDEX_CSV(n)] = null;
const web = (over = {}) => async u => {
  if (over[u] !== undefined) return over[u] === null ? new Response('', { status: 404 }) : new Response(over[u]);
  if (pages[u]) return new Response(pages[u]);
  if (u.includes('/csv/Chart')) return new Response(chart(u.match(/Chart0(\d)/)[1]), { headers: { 'last-modified': 'Wed, 04 Nov 2026 02:48:55 GMT' } });
  return files[u] ? new Response('%PDF-' + files[u]) : new Response('', { status: 404 });
};
const now = new Date('2026-12-22T09:30:00Z'), pdfToText = b => b.toString('utf8').slice(5), base = { now, pdfToText, sources: ['index-taipei', 'index-ntpc'] };

test('fetch, import, read back; a rerun sends nothing and a restated month sends only that month', async () => {
  const db = openD1(); migrate(db);
  assert.equal((await priceIndex(db)).complete, false);
  let r = await runFetch({ ...base, fetchImpl: web(), index: true, since: '2026-01', dryRun: true });
  const recent = r.sources['index-ntpc'].built; assert.deepEqual([recent[0].period, recent.length], ['2026-01', 8]);
  assert.equal(r.sources['index-taipei'].built.filter(b => b.metric === 'housing_price_index').length, 9);
  assert.match(r.sources['index-taipei'].notes.join(), /季指數失敗：taipei quarters: 2025Q2 follows 2023Q4/); // a hole between the annex and the reports is not imported
  const all = await runFetch({ ...base, fetchImpl: web(), index: true, since: '2012-08', dryRun: true });
  const posted = [], api = async (m, p, b) => {
    if (m === 'GET') { const x = await worker.fetch(new Request('https://h' + p), { HOUSING_DB: db }); return { status: x.status, body: await x.json() }; }
    posted.push([p, b]); return { status: 201, body: p.endsWith('batches') ? await importBatch(db, b) : {} };
  };
  for (const s of Object.values(all.sources)) for (const b of s.built) assert.equal((await importBatch(db, b)).status, 'verified');
  const q = parseTaipeiQuarterReport(report), { buildTaipeiQuarterBatch } = await import('../tools/price-index.mjs');
  for (const [p, v] of q) await importBatch(db, buildTaipeiQuarterBatch(p, v, { url: www('q.pdf'), meta: { source_url: TAIPEI_ITEM(S2), fetched_at: '2026-12-22T00:00:00Z' } }));
  const d = await priceIndex(db);
  assert.equal(d.complete, true); assert.deepEqual([d.series.taipei.base, d.series.ntpc.base], [2018, 2025]);
  assert.equal(d.series.taipei.values['全市'].length, 170); assert.equal(d.series.taipei_districts.values['大安區'].at(-1), 126.49); assert.equal(d.series.ntpc_quarter.values['新成屋'].at(-1), 101.26);
  r = await runFetch({ ...base, api, fetchImpl: web() });
  assert.equal(posted.filter(x => x[0].endsWith('batches')).length, 0, JSON.stringify(r.sources));
  const c = decodeCsv(chart(1)); assert.match(c, /^113M05,/m);
  posted.length = 0; await runFetch({ ...base, api, fetchImpl: web({ [NTPC_INDEX_CSV(1)]: c.replace(/^113M05,[\d.]+/m, '113M05,99.99') }) });
  assert.deepEqual(posted.filter(x => x[0].endsWith('batches')).map(x => [x[1].metric, x[1].period]), [['ntpc_price_index', '2024-05']]);
  assert.equal((await priceIndex(db)).series.ntpc.values['全市'][141], 99.99);
});

test('failures stay per source, and nothing runs until the site lists the metrics', async () => {
  const r = await runFetch({ ...base, index: true, dryRun: true, since: '2026-01', fetchImpl: web({ [NTPC_INDEX_CSV(3)]: null, [www('m.pdf')]: '<html>' }) });
  assert.equal(r.sources['index-ntpc'].built.length, 0); assert.equal(r.sources['index-ntpc'].checks, 2); assert.match(r.sources['index-taipei'].notes[0], /台北月指數失敗/);
  const off = await runFetch({ ...base, dryRun: true, fetchImpl: web() }); assert.match(off.sources['index-ntpc'].notes[0], /略過/);
  assert.deepEqual(parseQuarterList(pages[TAIPEI_LIST]), [{ period: '2026Q2', s: S2 }]);
});
