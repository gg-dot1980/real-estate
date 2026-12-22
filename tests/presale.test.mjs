import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openD1, migrate } from './d1-shim.mjs';
import { importBatch, series } from '../src/store.js';
import { runFetch, backoff } from '../tools/fetch-sources.mjs';
import { TAIPEI_LIST } from '../tools/sources.mjs';
import { PRESALE_ARCHIVE, parsePresaleList, findPresaleFile, presaleDate, odtText, parsePresaleText, earlierTotals, buildPresaleBatches } from '../tools/presale.mjs';

backoff.ms = 1;
const fx = n => readFileSync(new URL('fixtures/taipei-presale-' + n, import.meta.url), 'utf8');
const q3 = fx('114q3.txt'), q4 = fx('114q4.txt'), q1 = fx('115q1.txt'), odt = fx('115q3.xml');
const at = '2026-12-22T00:00:00Z', doc = (t, p) => ({ ...parsePresaleText(t, p), url: PRESALE_ARCHIVE.find(a => a.period === p).url, published_at: '2026-01-29', raw_sha256: 'a'.repeat(64) });

test('report text: PDF with four quarters, PDF with one, and ODT', () => {
  const a = parsePresaleText(q4, '2025Q4');
  assert.deepEqual([...a.districts].map(([p, r]) => [p, r[0].value]), [['2025Q1', 29], ['2025Q2', 36], ['2025Q3', 26], ['2025Q4', 40]]);
  assert.equal(a.districts.get('2025Q4').find(r => r.area === '文山區').value, 13); assert.equal(a.filed, 1090);
  assert.deepEqual(a.totals['2024Q4'], { q: 33, half: 50, year: 86 });
  const b = parsePresaleText(q1, '2026Q1'); assert.deepEqual([...b.districts.keys()], ['2026Q1']); assert.equal(b.districts.get('2026Q1').find(r => r.area === '萬華區').value, 0); assert.equal(b.filed, 1075);
  const c = parsePresaleText(odtText(odt), '2026Q3'); assert.deepEqual([...c.districts.values()].map(r => r[0].value), [42, 47, 44]); assert.equal(c.districts.get('2026Q3').find(r => r.area === '大安區').value, 10); assert.equal(c.filed, 1026);
  assert.throws(() => parsePresaleText(q4, '2026Q1'), /not 2026Q1/);
  assert.throws(() => parsePresaleText(q4.replace(/(文山區\s+6\s+10\s+5\s+)13/, '$112'), '2025Q4'), /do not add up/);
  assert.throws(() => parsePresaleText(q4.replace('1,090', '1,900'), '2025Q4'), /is not 3\.67%/);
  assert.throws(() => parsePresaleText('改版', '2025Q4'), /section not found/);
});

test('older city totals follow from the printed sums, and a contradiction is refused', () => {
  const docs = [doc(q3, '2025Q3'), doc(q4, '2025Q4')], t = earlierTotals(docs);
  assert.deepEqual(['2023Q4', '2024Q1', '2024Q2', '2024Q3', '2024Q4', '2025Q1'].map(p => t.get(p)), [19, 10, 26, 17, 33, 29]);
  docs[1].totals['2024Q4'].half = 51; assert.throws(() => earlierTotals(docs));
});

test('list, attachment and date from the news pages', () => {
  const row = (s, t) => `<a href="News_Content.aspx?n=0ABE9F8A3E5B75C2&sms=72544237BBE4C5F6&s=${s}" title="${t}">`;
  assert.deepEqual(parsePresaleList(row('CBCD31D30BCA820B', '臺北市115年第3季預售建案資訊動態季報') + row('3C1B820B6117FC26', '臺北市115Q2不動產市場動態分析')), [PRESALE_ARCHIVE.at(-1)]);
  const link = (u, x, t) => `<a  href="https://www-ws.gov.taipei/Download.ashx?u=${u}&n=x&icon=..${x}" title="[另開新視窗]"  data-title="${t}">`;
  assert.deepEqual(findPresaleFile(link('A', 'odp', '季報_季報摘要') + link('B', 'pdf', '動態季報_季報摘要') + link('C', 'odt', '預售建案資訊動態季報115Q3')), { url: 'https://www-ws.gov.taipei/Download.ashx?u=C&n=x&icon=..odt', type: 'odt' });
  assert.equal(findPresaleFile('<a>'), null); assert.equal(presaleDate('<li>發布日期：115-11-06</li>'), '2026-11-06');
});

test('import and read back: early quarters are city only, zero stays zero', async () => {
  const db = openD1(); migrate(db);
  const bs = buildPresaleBatches([doc(q3, '2025Q3'), doc(q4, '2025Q4'), doc(q1, '2026Q1')], { from: '2023Q4', fetched_at: at });
  assert.equal(bs.length, 10 + 3);
  for (const b of bs) assert.equal((await importBatch(db, b)).status, 'verified');
  const { presale_cancellations: c, presale_filings: n } = (await series(db)).series;
  assert.deepEqual(c.periods, ['2023Q4', '2024Q1', '2024Q2', '2024Q3', '2024Q4', '2025Q1', '2025Q2', '2025Q3', '2025Q4', '2026Q1']);
  assert.deepEqual(c.values['台北市'], [19, 10, 26, 17, 33, 29, 36, 26, 40, 42]); assert.deepEqual(c.values['內湖區'], [null, null, null, null, null, 0, 1, 3, 1, 6]);
  assert.deepEqual(n.values['台北市'], [961, 1090, 1075]);
  await assert.rejects(importBatch(db, { ...bs[0], batch_id: 'x-1', rows: [{ area: '板橋區', value: 1 }] }), /area_out_of_scope/);
});

test('fetch: newest report by default, archive with --since, failure recorded, waits for the site', async () => {
  const now = new Date('2026-12-22T09:30:00Z'), s = u => new URL(u).searchParams.get('s'), texts = { F40983BFD0A210D9: q3, '0D4162239103D011': q4, A8C5660FB70C5634: q1 };
  const archive = PRESALE_ARCHIVE.filter(a => texts[s(a.url)] || a.period === '2026Q3');
  const listed = `<a href="News_Content.aspx?n=0&s=CBCD31D30BCA820B" title="臺北市115年第3季預售建案資訊動態季報">`;
  const web = async u => u === TAIPEI_LIST ? new Response(listed) : u.includes('Download.ashx') ? new Response(new URL(u).searchParams.get('u')) : new Response(`發布日期：115-11-06 <a href="https://www-ws.gov.taipei/Download.ashx?u=${s(u)}&icon=..${s(u) === 'CBCD31D30BCA820B' ? 'odt' : 'pdf'}" data-title="動態季報">`);
  const run = o => runFetch({ fetchImpl: web, pdfToText: b => texts[b.toString()] ?? '', unzip: () => ({ 'content.xml': odt }), now, sources: ['presale'], dryRun: true, ...o }).then(r => r.sources.presale);
  let r = await run({ presale: true }); assert.deepEqual(r.built.map(b => b.period), ['2026Q1', '2026Q2', '2026Q3', '2026Q3']); assert.equal(r.checks, 0);
  r = await run({ presale: true, since: '2023-10' }); assert.equal(archive.length, 4); assert.equal(r.checks, 2); assert.match(r.notes[0], /section not found/); // 2026Q2 has no fixture: nothing is sent
  assert.equal(r.built.length, 0);
  r = await run({}); assert.match(r.notes[0], /略過/);
});
