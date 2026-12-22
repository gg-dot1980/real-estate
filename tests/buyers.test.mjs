import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch, buyers } from '../src/store.js';
import { BUYER_GROUPS } from '../src/registry.js';
import { runFetch, backoff } from '../tools/fetch-sources.mjs';
import { BUYER_KINDS, QUERY_URL, findBuyerTable, parseBuyerOds, fillHoles, queryForm, parseQueryResult, lastQueryQuarter, pause } from '../tools/buyers.mjs';

backoff.ms = 1; pause.ms = 0;
// 聯徵中心表三、表七、表十九的真實筆數，2025Q1～2025Q3。2025Q2 的表十九漏列 0-20 萬。
const real = JSON.parse(readFileSync(new URL('fixtures/jcic-buyers-national.json', import.meta.url), 'utf8')), QS = ['2025Q1', '2025Q2', '2025Q3'];
const row = c => `<table:table-row>${c.map(v => `<table:table-cell><text:p>${String(v).replace('>', '&gt;')}</text:p></table:table-cell>`).join('')}</table:table-row>`;
const ods = (metric, data = real[metric]) => row([BUYER_KINDS[metric].table + '(流量)']) + row(['期別', BUYER_KINDS[metric].head, '樣本數']) + Object.entries(data).flatMap(([p, l]) => l.map(([g, n]) => row([p, g, n.toLocaleString('en-US')]))).join('');
const parsed = (edit = x => x) => { const d = edit(structuredClone(real)); return Object.fromEntries(Object.keys(real).map(m => [m, parseBuyerOds(ods(m, d[m]), m)])); };
const links = Object.values(BUYER_KINDS).map(({ table }, i) => `<a title='${table}.ods(附件下載,另開新視窗)' href='fileRename/fileRename.aspx?T${i}' target='_blank'>x</a>`).join('');

test('national: bins become groups, and one missing bin is the difference from the other tables', () => {
  const n = fillHoles(parsed());
  assert.deepEqual(n.buyer_age.get('2025Q2'), Object.fromEntries(Object.entries(BUYER_GROUPS.buyer_age).map(([g, [a, b]]) => [g, real.buyer_age['2025Q2'].filter(([k]) => +k.split('-')[0] >= a && +k.split('-')[0] < (b ?? 999)).reduce((s, [, v]) => s + v, 0)])));
  assert.equal(n.buyer_income.get('2025Q2').i0, 10815); // the query site gives the same number for 0-60
  assert.throws(() => fillHoles(parsed(d => { d.buyer_age['2025Q1'][3][1] += 1; return d; })), /2025Q1 is 1 short/);
  assert.throws(() => fillHoles(parsed(d => { d.buyer_income['2025Q2'].pop(); return d; })), /short of the other tables/); // two bins missing
  assert.throws(() => parsed(d => { d.buyer_age['2025Q1'][0][0] = '20-35'; return d; }), /does not fit a group/);
  assert.throws(() => parsed(d => { delete d.buyer_age['2025Q2']; return d; }), /not contiguous/);
  assert.equal(findBuyerTable(links, 'buyer_income'), 'https://www.jcic.org.tw/main_ch/fileRename/fileRename.aspx?T1'); assert.equal(findBuyerTable('<html>', 'buyer_age'), null);
});

// 查詢網的假伺服器：表單、結果表的格式與正式站相同；state 對不上就回 404 頁面。
const page = (body = '', state = 's1') => `<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="${state}" /><select name="ctl00$ContentPlaceHolder1$F_DATA_PERIOD_E" id="x">${QS.map(q => `<option value="${q}">${q}</option>`).join('')}</select><select name="ctl00$ContentPlaceHolder1$F_PERSON_AGE_S"></select>${body}`;
const cell = (n, i) => `<td><font> <span id="ContentPlaceHolder1_Tabs_Panel_Table_gvPaging_MG_COUNT_${i}">${n.toLocaleString('en-US')}</span></font></td>`;
const result = (list, total = list.reduce((s, [, n]) => s + n, 0)) => `<table id="ContentPlaceHolder1_Tabs_Panel_Table_gvPaging">${[['資料期間統計', total], ...list].map(([p, n], i) => `<tr><td>${i + 1}</td><td><font>${p}</font></td><td>平均數</td>${cell(n, i)}</tr>`).join('')}</table>`;
const P = 'ctl00$ContentPlaceHolder1$', sizes = [30, 25, 20, 15, 10];
function site({ flaky = 0, wrong = 0, last } = {}) {
  let bad = flaky; const log = [];
  return { log, fetchImpl: async (u, o = {}) => {
    if (u.includes('docDetail')) return new Response(links);
    if (u.includes('fileRename')) return new Response('PK' + u.at(-1));
    assert.equal(u, QUERY_URL);
    if (!o.body) { log.push('open'); return new Response(last ? page().replaceAll('2025Q3', last) : page(), { headers: { 'set-cookie': 'sid=1; path=/' } }); }
    assert.match(o.headers.cookie, /sid=1/);
    if (bad-- > 0) { log.push('404'); return new Response('<h2>404</h2>找不到這個網頁'); }
    const f = new URLSearchParams(o.body), k = f.get(P + 'F_BUILDING_CITY') === 'A' ? 1 : 2, from = f.get(P + 'F_DATA_PERIOD_S'), to = f.get(P + 'F_DATA_PERIOD_E');
    const hit = Object.entries(BUYER_KINDS).map(([m, { field, pad }]) => Object.values(BUYER_GROUPS[m]).findIndex(([a, b]) => f.get(P + field + '_S') === String(a).padStart(pad, '0') && f.get(P + field + '_E') === (b == null ? 'ZZ' : String(b).padStart(pad, '0')))).find(i => i >= 0);
    const open = JSON.parse(f.get('ctl00_ContentPlaceHolder1_RadPane2_ClientState') || '{"collapsed":true}').collapsed === false; // closed: the site ignores the conditions
    log.push('ask'); return new Response(page(result(QS.filter(q => q >= from && q <= to).map(q => [q, k * (open && hit != null ? sizes[hit] + (hit === 4 ? wrong : 0) : 100)]))));
  } };
}
const unzip = buf => ({ 'content.xml': ods(Object.keys(BUYER_KINDS)[+buf.toString()[2]]) });
const run = (s, o = {}) => runFetch({ now: new Date('2026-01-10T00:00:00Z'), sources: ['buyers'], buyers: true, dryRun: true, since: '2025-01', unzip, fetchImpl: s.fetchImpl, ...o }).then(r => r.sources.buyers);

test('query site: conditions, result rows and the period total', () => {
  const f = new URLSearchParams(queryForm(page(), { city: '新北市', from: '2025Q1', to: '2025Q3', metric: 'buyer_income', group: 'i300' }));
  assert.deepEqual(['F_BUILDING_CITY', 'F_PERSON_INCOME_S', 'F_PERSON_INCOME_E', 'F_PERSON_AGE_S'].map(k => f.get(P + k)), ['F', '300', 'ZZ', '00']); assert.equal(f.get('__VIEWSTATE'), 's1');
  const o = { from: '2025Q1', to: '2025Q2' }, rows = [['2025Q1', 1234], ['2025Q2', 20]];
  assert.deepEqual([...parseQueryResult(result(rows), o)], rows); assert.equal(lastQueryQuarter(page()), '2025Q3');
  assert.throws(() => parseQueryResult(result(rows, 1), o), /do not add up/);
  assert.throws(() => parseQueryResult(result(rows.slice(1)), o), /got 2025Q2-2025Q2/); // fewer than 10 loans are not disclosed
  assert.throws(() => parseQueryResult('<html>', o), /no result table/);
});

test('fetch, import and read back: a 404 from another server is retried, a rerun adds nothing', async () => {
  const s = site({ flaky: 2 }), r = await run(s);
  assert.equal(r.checks, 0, r.notes.join()); assert.equal(r.built.length, 9); assert.equal(s.log.filter(x => x === 'ask').length, 32); assert.equal(s.log.filter(x => x === 'open').length, 3);
  const db = openD1(); migrate(db); assert.equal((await buyers(db)).complete, false);
  for (const b of r.built) assert.equal((await importBatch(db, b)).status, 'verified', b.batch_id);
  for (const b of r.built) assert.equal((await importBatch(db, { ...b, fetched_at: '2026-01-11T00:00:00Z' })).idempotent_replay, true);
  const d = await (await worker.fetch(new Request('https://h/api/v1/buyers'), { HOUSING_DB: db })).json(); assert.equal(d.complete, true);
  assert.deepEqual(d.series.buyer_age.periods, QS); assert.deepEqual(d.series.buyer_age.values['新北市'].a60, [20, 20, 20]); assert.equal(d.series.buyer_income.values['全國'].i0[1], 10815);
  await assert.rejects(importBatch(db, { ...r.built[0], batch_id: 'x-district', rows: [{ area: '板橋區', segment: 'a20', value: 1 }] }), /area_out_of_scope/);
});

test('fetch: groups that do not add up are refused; the site is left alone until the next quarter is due', async () => {
  const bad = await run(site({ wrong: 1 })); assert.equal(bad.built.length, 0); assert.equal(bad.checks, 3); assert.match(bad.notes.join(), /groups add up to 101, the city has 100/);
  const few = await run(site({ wrong: -1 })); assert.equal(few.built.length, 9); assert.match(few.notes.join(), /buyer_age 台北市 2025Q1 有 1 筆不在任何一組/); // one loan the conditions never match
  assert.equal((await run(site({ wrong: -10 }))).built.length, 0);
  const down = await run(site({ flaky: 99 })); assert.equal(down.built.length, 0); assert.match(down.notes.join(), /no result page/);
  const off = await run(site(), { buyers: false }); assert.match(off.notes.join(), /尚未支援/);
  const api = actual => async (m, p) => ({ status: 200, body: p.endsWith('status') ? { version: '9.0.0', metrics: [{ metric: 'buyer_age', actual_period: actual }] } : {} });
  const at = async (now, actual) => { const s = site(), r = await run(s, { now: new Date(now), since: undefined, api: api(actual), buyers: undefined }); return [s.log.length, r]; };
  assert.equal((await at('2026-02-01T00:00:00Z', '2025Q3'))[0], 0);
  const [n, late] = await at('2026-03-20T00:00:00Z', '2025Q3'); assert.equal(n, 1); assert.equal(late.checks, 3); assert.equal(late.built.length, 0);
});
