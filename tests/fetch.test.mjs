// Incremental source fetch: parsers on saved public fixtures, then end-to-end through the signed API on a test D1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { generateKeyPairSync, createPublicKey } from 'node:crypto';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { signHeaders } from '../src/auth.js';
import { signer } from '../tools/dev-client.mjs';
import { parseNtpcPdfText, parseTaipeiRelease, parseTaipeiList, parseTaipeiKeyPdfText, findTaipeiKeyPdf, parseTaipeiYearbookText, parseTaipeiYearbookList, TAIPEI_YEARBOOK_LIST, TAIPEI_YEARBOOK_READ, NTPC_PDF, NTPC_PDFS, TAIPEI_LIST, TAIPEI_ITEM, addMonths } from '../tools/sources.mjs';
import { TAIPEI_DISTRICTS } from '../src/registry.js';
import { runFetch, nextSlot, backoff } from '../tools/fetch-sources.mjs';

const fx = f => readFileSync(new URL('fixtures/' + f, import.meta.url), 'utf8');
const KEY_09 = fx('taipei-key-2026-09.txt'), NTPC_TXT = fx('ntpc-202611.txt'), TPE_09 = fx('taipei-2026-09.html'), TPE_07 = fx('taipei-2026-07.html'), LIST = fx('taipei-list.html');
const meta = { ym: '2026-11', source_url: NTPC_PDF('2026-11'), raw_sha256: 'a'.repeat(64), published_at: '2026-12-01', fetched_at: '2026-12-21T00:00:00Z' };

test('ntpc PDF text: 29 districts, both columns, totals 4,347 / 3,800', () => {
  const [oct, nov] = parseNtpcPdfText(NTPC_TXT, meta);
  assert.deepEqual([oct.period, nov.period], ['2026-10', '2026-11']);
  assert.equal(oct.rows.length, 29); assert.equal(nov.rows.length, 29);
  assert.deepEqual([oct.expect.total, nov.expect.total], [4347, 3800]);
  assert.equal(nov.rows.reduce((s, r) => s + r.value, 0), 3800);
  assert.deepEqual(nov.rows.find(r => r.area === '板橋區'), { area: '板橋區', value: 636 });
  assert.equal(parseNtpcPdfText(NTPC_TXT, meta)[1].batch_id, nov.batch_id, 'same content -> same batch id');
  assert.equal(parseNtpcPdfText(NTPC_TXT, { ...meta, fetched_at: '2027-01-01T00:00:00Z' })[1].batch_id, nov.batch_id, 'fetched_at does not change id');
  assert.throws(() => parseNtpcPdfText(NTPC_TXT, { ...meta, ym: '2026-12' }), /title period/);
  assert.throws(() => parseNtpcPdfText('nothing here', meta), /not found/);
});

test('taipei release: city KPIs, index segments, district change, previous month', () => {
  const bs = parseTaipeiRelease(TPE_09, { period: '2026-09', source_url: TAIPEI_ITEM('7076D7CDB4509AAC'), fetched_at: 'x' });
  const get = (m, p) => bs.find(b => b.metric === m && b.period === p);
  assert.equal(get('taipei_transactions', '2026-09').rows[0].value, 423);
  assert.equal(get('taipei_transactions', '2026-08').rows[0].value, 485);
  assert.equal(get('taipei_transaction_amount', '2026-09').rows[0].value, 140.13);
  assert.deepEqual(get('housing_price_index', '2026-09').rows.map(r => r.value), [130.17, 143.36, 112.59, 129.63]);
  assert.deepEqual(get('housing_price_index', '2026-08').rows.map(r => r.value), [131.67, 144.67, 114.14, 130.98]);
  assert.deepEqual(get('taipei_district_change', '2026-09').rows.map(r => [r.segment, r.value]), [['up', 2], ['down', 10]]);
  assert.equal(get('taipei_transactions', '2026-09').published_at, '2026-12-17');
  const jul = parseTaipeiRelease(TPE_07, { period: '2026-07', source_url: 'https://land.gov.taipei/x', fetched_at: 'x' });
  assert.deepEqual(jul.find(b => b.metric === 'taipei_district_change').rows.map(r => [r.segment, r.value]), [['up', 3], ['down', 8], ['flat', 1]]);
  assert.throws(() => parseTaipeiRelease(TPE_09, { period: '2026-10', source_url: 'u', fetched_at: 'x' }), /title period/);
  assert.throws(() => parseTaipeiRelease(TPE_09.replace('2區增加', '3區增加'), { period: '2026-09', source_url: 'u', fetched_at: 'x' }), /12 districts/);
  assert.deepEqual(parseTaipeiList(LIST).map(i => i.period), ['2026-09', '2026-08', '2026-07']);
});

test('nextSlot: next weekday 17:30 Taipei', () => {
  assert.equal(nextSlot(new Date('2026-12-21T00:00:00Z')), '2026-12-21T09:30:00Z'); // Mon 08:00 -> Mon 17:30
  assert.equal(nextSlot(new Date('2026-12-21T09:30:00Z')), '2026-12-22T09:30:00Z');
  assert.equal(nextSlot(new Date('2026-12-25T10:00:00Z')), '2026-12-28T09:30:00Z'); // Fri evening -> Mon
});

// ---------- end to end ----------
const HOST = 'housing.test', BASE = 'https://' + HOST;
const k = generateKeyPairSync('ed25519');
const DEV = await signer(k.privateKey), PUB = createPublicKey(k.privateKey).export({ format: 'pem', type: 'spki' });
const snapshots = readdirSync(new URL('../data/batches/', import.meta.url)).sort().map(f => JSON.parse(readFileSync(new URL('../data/batches/' + f, import.meta.url), 'utf8')));

function site() {
  const db = openD1(); migrate(db);
  const env = { HOUSING_DB: db, RE_DEV_PUBLIC_KEY: PUB, RE_SITE_HOST: HOST, RE_APP_VERSION: 'test', ASSETS: { fetch: () => new Response('asset') } };
  const api = async (method, path, body) => {
    const url = BASE + path, text = body ? JSON.stringify(body) : '', headers = { 'content-type': 'application/json' };
    if (path.startsWith('/api/v1/dev/')) Object.assign(headers, await signHeaders({ url, method, body: text, ...DEV }));
    const res = await worker.fetch(new Request(url, { method, headers, body: body ? text : undefined }), env);
    return { status: res.status, body: await res.json() };
  };
  const count = async () => (await db.prepare('SELECT COUNT(*) n FROM observations').first()).n;
  return { db, api, count };
}

// Fake source web: documents keyed by URL; NTPC answers 500 for files that do not exist, like the real site.
function web(docs, { down = false } = {}) {
  return async url => {
    if (down) throw new Error('ECONNRESET');
    if (url in docs) return new Response(docs[url], { status: 200, headers: { 'last-modified': 'Tue, 01 Dec 2026 06:00:00 GMT' } });
    if (url.includes('i.land.ntpc.gov.tw/iland/images/')) return new Response('error', { status: 500 });
    if (url === 'https://i.land.ntpc.gov.tw/iland/') return new Response('<html>home</html>', { status: 200 });
    return new Response('not found', { status: 404 });
  };
}
const PDF = '%PDF-1.7 fixture';
const fakePdf = text => buf => { assert.ok(buf.toString().startsWith('%PDF-')); return text; };
const docs = () => ({ [NTPC_PDF('2026-11')]: PDF, [TAIPEI_LIST]: LIST, [TAIPEI_ITEM('7076D7CDB4509AAC')]: TPE_09 });
backoff.ms = 1;
const NOW = new Date('2026-12-21T09:30:00Z');

async function seeded() {
  const s = site();
  for (const b of snapshots) assert.equal((await s.api('POST', '/api/v1/dev/batches', b)).body.status, 'verified');
  return s;
}

test('first run imports live batches without new revisions when values match the snapshot; rerun writes nothing', async () => {
  const s = await seeded(), before = await s.count();
  const r1 = await runFetch({ api: s.api, fetchImpl: web(docs()), pdfToText: fakePdf(NTPC_TXT), now: NOW });
  const all = [...r1.sources.ntpc.batches, ...r1.sources.taipei.batches];
  assert.equal(all.length, 9);
  assert.ok(all.every(b => b.http === 201 && b.status === 'verified' && b.new_revisions === 0), JSON.stringify(all));
  assert.equal(await s.count(), before, 'identical values append no revisions');
  const r2 = await runFetch({ api: s.api, fetchImpl: web(docs()), pdfToText: fakePdf(NTPC_TXT), now: new Date(NOW.getTime() + 86400e3) });
  assert.ok([...r2.sources.ntpc.batches, ...r2.sources.taipei.batches].every(b => b.replay), 'rerun is idempotent');
  assert.equal(await s.count(), before);
  const snap = (await s.api('GET', '/api/v1/snapshot')).body;
  assert.equal(snap.complete, true); assert.deepEqual(snap.totals.ntpc, [4347, 3800]);
  assert.deepEqual(snap.periods, { ntpc: ['2026-10', '2026-11'], taipei: ['2026-08', '2026-09'], loans: '2026Q2' });
});

test('new period becomes current; revised value appends a revision; incomplete document is rejected and does not replace', async () => {
  const s = await seeded();
  // December published in January with a revised November figure for 板橋區 (636 -> 640, total 3804).
  const [, nov] = parseNtpcPdfText(NTPC_TXT, meta);
  const novRev = nov.rows.map(r => r.area === '板橋區' ? { ...r, value: 640 } : r);
  const decRows = nov.rows.map(r => r.area === '板橋區' ? { ...r, value: 700 } : r);
  const ntpcDoc = (prev, cur) => `   115年12月買賣移轉棟數統計表\n  115年11月     115年12月\n   棟數  棟數  棟數排序\n` +
    prev.map((r, i) => `${r.area}   ${r.value}   ${cur[i].value}   1   0.00%   0`).join('\n') +
    `\n全市   ${prev.reduce((a, r) => a + r.value, 0)}   ${cur.reduce((a, r) => a + r.value, 0)}   -0.1%   0\n   115年12月買賣移轉件數統計表\n`;
  const dec = ntpcDoc(novRev, decRows);
  const d = { ...docs(), [NTPC_PDF('2026-12')]: PDF };
  const byUrl = { [NTPC_PDF('2026-11')]: NTPC_TXT, [NTPC_PDF('2026-12')]: dec };
  let lastUrl; const fetchImpl = async (url, o) => { lastUrl = url; return web(d)(url, o); };
  const r = await runFetch({ api: s.api, fetchImpl, pdfToText: () => byUrl[lastUrl], now: new Date('2027-01-05T09:30:00Z'), sources: ['ntpc'] });
  const b = r.sources.ntpc.batches;
  assert.deepEqual(b.map(x => [x.period, x.status, x.new_revisions]), [['2026-10', 'verified', 0], ['2026-11', 'verified', 0], ['2026-11', 'verified', 1], ['2026-12', 'verified', 29]]);
  const snap = (await s.api('GET', '/api/v1/snapshot')).body;
  assert.deepEqual(snap.periods.ntpc, ['2026-11', '2026-12']);
  assert.deepEqual(snap.districts.find(x => x[0] === '板橋區'), ['板橋區', 640, 700]);
  assert.deepEqual(snap.totals.ntpc, [3804, 3864]);
  // A later document missing one district is rejected; the verified December values stay.
  const broken = dec.replace(/^貢寮區.*\n/m, '').replace(/^(板橋區\s+)640(\s+)700/m, '$1640   999');
  byUrl[NTPC_PDF('2026-12')] = broken;
  const r2 = await runFetch({ api: s.api, fetchImpl, pdfToText: () => byUrl[lastUrl], now: new Date('2027-01-06T09:30:00Z'), sources: ['ntpc'], since: '2026-12' });
  assert.equal(r2.sources.ntpc.batches.find(x => x.period === '2026-12').status, 'rejected');
  assert.deepEqual((await s.api('GET', '/api/v1/snapshot')).body.districts.find(x => x[0] === '板橋區'), ['板橋區', 640, 700]);
});

test('unpublished and unreachable sources become checks with retry_at; nothing is written as data', async () => {
  const s = await seeded(), before = await s.count();
  // 2027-01-05: December PDF overdue (expected 01-03) -> missing; Taipei 2026-10 release due 2027-01-28 -> pending.
  const r = await runFetch({ api: s.api, fetchImpl: web({ [TAIPEI_LIST]: LIST, [TAIPEI_ITEM('7076D7CDB4509AAC')]: TPE_09 }), pdfToText: () => NTPC_TXT, now: new Date('2027-01-05T09:30:00Z') });
  assert.equal(r.retry_at, '2027-01-06T09:30:00Z');
  const st = (await s.api('GET', '/api/v1/status')).body;
  const q = st.retry_queue.map(c => [c.metric, c.period, c.status]);
  assert.ok(q.some(c => c[0] === 'building_transfers' && c[1] === '2026-12' && c[2] === 'missing'), JSON.stringify(q));
  assert.ok(q.some(c => c[0] === 'housing_price_index' && c[1] === '2026-10' && c[2] === 'pending'), JSON.stringify(q));
  // Source down.
  const r2 = await runFetch({ api: s.api, fetchImpl: web({}, { down: true }), pdfToText: () => '', now: new Date('2027-01-06T09:30:00Z') });
  assert.match(JSON.stringify(r2.sources), /source_unreachable|來源無法連線/);
  const q2 = (await s.api('GET', '/api/v1/status')).body.retry_queue;
  assert.ok(q2.some(c => c.status === 'unavailable' && c.metric === 'building_transfers'));
  assert.equal(await s.count(), before, 'no data rows from failed runs');
  assert.equal(addMonths('2026-12', 1), '2027-01');
});

test('dry run builds batches without writing', async () => {
  const s = await seeded(), before = await s.count();
  const r = await runFetch({ api: s.api, fetchImpl: web(docs()), pdfToText: fakePdf(NTPC_TXT), now: NOW, dryRun: true });
  assert.equal(r.sources.ntpc.built.length, 2); assert.equal(r.sources.ntpc.batches.length, 0);
  assert.equal(await s.count(), before);
});

test('taipei key PDF: 12 districts that add up to the city totals; release with attachment imports district batches', async () => {
  const d = parseTaipeiKeyPdfText(KEY_09, '2026-09');
  assert.equal(d.transactions.length, 12); assert.equal(d.amount.length, 12);
  assert.equal(d.transactions.reduce((a, r) => a + r.value, 0), 423);
  assert.equal(+d.amount.reduce((a, r) => a + r.value, 0).toFixed(2), 140.13);
  assert.deepEqual(d.transactions.find(r => r.area === '中山區'), { area: '中山區', value: 63 });
  assert.throws(() => parseTaipeiKeyPdfText(KEY_09, '2026-08'), /title period/);
  assert.throws(() => parseTaipeiKeyPdfText(KEY_09.replace(/^中山 .*\n/m, ''), '2026-09'), /of 12 districts/);
  const PDF_URL = 'https://www-ws.gov.taipei/Download.ashx?u=abc&n=def&icon=..pdf';
  const html = TPE_09.replace('</div>', `<a href="${PDF_URL.replace(/&/g, '&amp;')}" data-ccms_hitcount_relfile='X' title="[另開新視窗]" data-title="11512動態資訊重點整理" target="_blank">重點整理</a></div>`);
  assert.equal(findTaipeiKeyPdf(html), PDF_URL);
  const s = await seeded(), docs2 = { [TAIPEI_LIST]: LIST, [TAIPEI_ITEM('7076D7CDB4509AAC')]: html, [PDF_URL]: PDF };
  const r = await runFetch({ api: s.api, fetchImpl: web(docs2), pdfToText: () => KEY_09, now: NOW, sources: ['taipei'], districtAmount: true });
  const dist = r.sources.taipei.batches.filter(b => b.new_revisions === 12);
  assert.deepEqual(dist.map(b => [b.metric, b.status]), [['taipei_transactions', 'verified'], ['taipei_transaction_amount', 'verified']], JSON.stringify(r.sources.taipei));
  const obs = (await s.api('GET', '/api/v1/observations?metric=taipei_transaction_amount&period=2026-09')).body.rows;
  assert.equal(obs.length, 13); assert.equal(obs.find(o => o.area === '大安區').value, 26.37);
  const snap = (await s.api('GET', '/api/v1/snapshot')).body;
  assert.deepEqual(snap.taipeiKpi.transactions, [485, 423], 'city KPI unaffected by district rows');
  assert.equal(snap.version, 'test'); assert.equal(snap.data_date, new Date(Date.parse(s.db.raw.prepare("SELECT fetched_at f FROM batches WHERE status='verified' ORDER BY seq DESC LIMIT 1").get().f) + 288e5).toISOString().slice(0, 10)); // the day in Taipei
  assert.deepEqual(snap.taipeiDistricts.periods, ['2026-09']); assert.equal(snap.taipeiDistricts.rows.length, 12);
  assert.deepEqual(snap.taipeiDistricts.rows.find(r => r[0] === '大安區'), ['大安區', 50, 26.37]);
  // Without the 0.3.0 site only district transactions are sent.
  const s2 = await seeded();
  const r2 = await runFetch({ api: s2.api, fetchImpl: web(docs2), pdfToText: () => KEY_09, now: NOW, sources: ['taipei'] });
  assert.equal(r2.sources.taipei.batches.filter(b => b.new_revisions === 12).length, 1);
  assert.equal((await s2.api('GET', '/api/v1/snapshot')).body.taipeiDistricts, null, 'counts without amounts are not shown as complete districts');
});

test('ntpc older layouts: untitled (2021), compatibility ideographs (2023-03), broken header (2023-10)', () => {
  for (const [f, ym, totals] of [['ntpc-202112.txt', '2021-12', [7113, 6934]], ['ntpc-202303.txt', '2023-03', [4387, 5539]], ['ntpc-202310.txt', '2023-10', [5304, 5955]]]) {
    const bs = parseNtpcPdfText(fx(f), { ...meta, ym });
    assert.deepEqual(bs.map(b => b.period), [addMonths(ym, -1), ym], f);
    assert.deepEqual(bs.map(b => b.expect.total), totals, f);
    for (const b of bs) { assert.equal(b.rows.length, 29, f); assert.equal(b.rows.reduce((a, r) => a + r.value, 0), b.expect.total, f); }
  }
  assert.throws(() => parseNtpcPdfText(fx('ntpc-202112.txt'), { ...meta, ym: '2022-01' }), /period/);
  // The file named 202010 holds 2020-09.
  assert.ok(NTPC_PDFS('2020-09').some(u => u.endsWith('/NEW/202010.pdf'))); assert.ok(!NTPC_PDFS('2020-10').some(u => u.endsWith('/NEW/202010.pdf')));
});

test('taipei yearbook table 10: 買賣 per district, spread-split title (2021) and single page (2024)', async () => {
  const y21 = parseTaipeiYearbookText(fx('taipei-yearbook-110.txt'), '2021'), y24 = parseTaipeiYearbookText(fx('taipei-yearbook-113.txt'), '2024');
  assert.equal(y21.total, 30901); assert.equal(y24.total, 29930);
  assert.equal(y21.rows.reduce((a, r) => a + r.value, 0), 30901);
  assert.deepEqual(y24.rows.find(r => r.area === '大安區'), { area: '大安區', value: 3206 });
  assert.throws(() => parseTaipeiYearbookText(fx('taipei-yearbook-113.txt'), '2023'), /year/);
  const LIST_HTML = '<a href="https://www-ws.gov.taipei/001/Upload/305/relfile/11487/1/a.pdf" title="113年地政統計" Target="_blank" >113年地政統計</a>';
  assert.deepEqual(parseTaipeiYearbookList(LIST_HTML), [{ year: '2024', url: 'https://www-ws.gov.taipei/001/Upload/305/relfile/11487/1/a.pdf' }]);
  // The table is number 12 in this year, and another table of buildings comes first.
  const y15 = parseTaipeiYearbookText('十一、臺北市辦理建物\n棟 數 9 9 9 9 9\n十二、臺北市辦理建物\n中華民國104年1月\n' + ['總計', ...TAIPEI_DISTRICTS].map((n, i) => `棟 數 5 1 4 ${i ? i : 78} 1\n${n}`).join('\n') + '\n所有權登記棟數及面積\n', '2015');
  assert.equal(y15.total, 78); assert.equal(y15.rows.length, 12);
  // Years read from scanned pages: every year adds up to the printed total.
  assert.deepEqual(Object.keys(TAIPEI_YEARBOOK_READ), Array.from({ length: 11 }, (_, i) => String(2003 + i)));
  for (const [y, d] of Object.entries(TAIPEI_YEARBOOK_READ)) { assert.equal(d.values.length, 12, y); assert.equal(d.values.reduce((a, b) => a + b, 0), d.total, y); }
  const s = await seeded(), docs3 = { [TAIPEI_YEARBOOK_LIST]: LIST_HTML, 'https://www-ws.gov.taipei/001/Upload/305/relfile/11487/1/a.pdf': PDF };
  const r = await runFetch({ api: s.api, fetchImpl: web(docs3), pdfToText: () => fx('taipei-yearbook-113.txt'), now: NOW, sources: ['yearbook'], since: '2024-01' });
  assert.deepEqual(r.sources.yearbook.batches.map(b => [b.period, b.status, b.new_revisions]), [['2024', 'verified', 12], ['2024', 'verified', 60]], JSON.stringify(r.sources.yearbook));
  const obs = (await s.api('GET', '/api/v1/observations?metric=taipei_building_transfers&period=2024')).body;
  assert.equal(obs.count, 12); assert.equal(obs.unit, '棟');
  const early = await runFetch({ api: s.api, fetchImpl: web(docs3), pdfToText: () => fx('taipei-yearbook-113.txt'), now: NOW, sources: ['yearbook'], since: '2012-01' });
  assert.deepEqual(early.sources.yearbook.batches.map(b => [b.period, b.status]), ['2012', '2013', '2024'].flatMap(y => [[y, 'verified'], [y, 'verified']]));
  // Gate: without the metric on the site the yearbook pass is skipped.
  const r2 = await runFetch({ api: s.api, fetchImpl: web(docs3), pdfToText: () => '', now: NOW, sources: ['yearbook'], yearbook: false });
  assert.equal(r2.sources.yearbook.batches.length, 0);
});
