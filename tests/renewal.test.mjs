import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openD1, migrate } from './d1-shim.mjs';
import worker from '../src/worker.js';
import { importBatch, renewal } from '../src/store.js';
import { runFetch, backoff } from '../tools/fetch-sources.mjs';
import { RENEWAL_SOURCES, parseTaipeiRenewal, parseTaipeiUnsafe, parseNtpcRenewal, parseNtpcUnsafe, buildRenewalBatches } from '../tools/renewal.mjs';
import { SOCIAL_TAIPEI, SOCIAL_NTPC, SOCIAL_CENTRAL, parseSocialTaipei, parseSocialNtpc, centralList, parseCentralCase, buildSocialBatch } from '../tools/social.mjs';

backoff.ms = 1;
const at = '2026-12-22T00:00:00Z', opt = { fetched_at: at, raw_sha256: 'a'.repeat(64), file: 'https://www-ws.gov.taipei/x.pdf' };
// Short excerpts in the layout pdftotext gives; 大⼤ in case 2 is the radical variant the real file contains.
const tpR = `本府核定之都市更新案實施者及規劃單位資料清冊(統計至115.11.30)
編號 行政區 案名   實施者   申請計畫日期 本府核定日期 開工日期 預計完工日期
          擬訂臺北市大安區仁愛段四小段54地號等3筆 台新國際
 1 大安區                  -       沈祖海聯合建築師事務所     2001/3/20    2002/3/21    2002/6/17    已完工
 2 ⼤安區 某案              -       某事務所                 2022/5/12    2025/6/6     2026/1/2     2029/1/1
 3 北投區 另案              -       某事務所                 2024/5/12    2026/6/6
`;
const tpU = `                 已核准3案
      資料統計至115年11月30日
1      1283.11 北投區   溫泉段四小段292地號等土地   臺北市北投區大興街          107/7/6     6    8
2       500.1  大安區   仁愛段                      臺北市大安區   失其效力     109/1/6     6    8
3       400    大安區   仁愛段                      臺北市大安區               115/2/16    6    8
`;
const ntR = '\uFEFFno.,zipcode,area,project,date\r\n1,242,新莊,某案(富景天下),"90.12.13事併權\n98.09.28 變更事併權(第1次)"\r\n2,220,板橋,"甲,乙案","114.02.03 事業計畫\n115.07.08權變"\r\n';
const ntU = `     更新日期：115年11月25日
編號 轄區             案名                  核准日期
        板橋區文化段1242-1255、
 1  板橋 1256地號      商業區  500  30     106年12月8日   4
 2  三重 某案          住宅區  500  30     115年1月8日    4
`;
const texts = { taipei_renewal_cases: tpR, taipei_unsafe_cases: tpU, ntpc_renewal_cases: ntR, ntpc_unsafe_cases: ntU };

test('lists: dates, states and cut-off are read; an unread row stops the import', () => {
  assert.deepEqual(parseTaipeiRenewal(tpR), { through: '2026-11-30', cases: [{ area: '大安區', date: '2002-03-21', segment: 'done' }, { area: '大安區', date: '2025-06-06', segment: 'building' }, { area: '北投區', date: '2026-06-06', segment: 'approved' }] });
  assert.deepEqual(parseTaipeiUnsafe(tpU).cases.map(c => c.date + c.segment), ['2018-07-06valid', '2020-01-06void', '2026-02-16valid']);
  assert.deepEqual(parseNtpcRenewal(ntR), { through: '2026-07-08', cases: [{ area: '新莊區', date: '2001-12-13', segment: 'all' }, { area: '板橋區', date: '2025-02-03', segment: 'all' }] });
  assert.deepEqual(parseNtpcUnsafe(ntU).cases.map(c => c.area + c.date), ['板橋區2017-12-08', '三重區2026-01-08']); assert.equal(parseNtpcUnsafe(ntU).through, '2026-11-25');
  assert.throws(() => parseTaipeiRenewal(tpR.replace(' 2 ⼤', ' ⼤')), /case 2 not read/);
  assert.throws(() => parseTaipeiRenewal(tpR.replace('3 北投區', '3 北頭區')), /unknown district/);
  assert.throws(() => parseTaipeiRenewal(tpR.replace('2026/6/6', '')), /no approval date/);
  assert.throws(() => parseTaipeiRenewal(tpR.replace('2026/6/6', '2026/12/6')), /after 2026-11-30/);
  assert.throws(() => parseTaipeiRenewal(tpR.replace('開工日期', '')), /columns changed/);
  assert.throws(() => parseTaipeiUnsafe(tpU.replace('已核准3案', '已核准4案')), /3\/4 cases/);
  assert.throws(() => parseNtpcUnsafe(ntU.replace('115年1月8日', '')), /no approval date/);
  assert.throws(() => parseNtpcRenewal(ntR.replace('90.12.13事併權', '審議中')), /does not start with a plan approval/);
  assert.throws(() => parseNtpcRenewal('<html>Request Rejected</html>'), /unexpected columns/);
});

const inventory = [
  { status: '已完工', name: '興隆', stockHouseholds: 100, district: '文山區', city: '臺北市' }, { status: '已完工', name: '退租空戶', stockHouseholds: 1, district: '新店區', city: '新北市' },
  { status: '施工中及待開工', name: '甲', stockHouseholds: 50, district: '文山區', city: '臺北市' }, { status: '規劃中', name: '乙', stockHouseholds: null, district: '大安區', city: '臺北市' },
  { status: '都更聯開分回', name: '都更', stockHouseholds: 30, district: '中正區', city: '臺北市' }];
const counts = [{ name: '已完工', count: 101 }, { name: '施工中及待開工', count: 50 }, { name: '規劃中', count: 0 }, { name: '都更聯開分回', count: 30 }];
const tr = (...c) => '<tr>' + c.map(x => `<td>${x}</td>`).join('') + '</tr>';
const ntS = `<p>更新日期：2026-12-15</p><table summary="已完工營運中"><thead><tr><th>案名</th><th>戶數</th></tr></thead>${tr(1, '三重大安段青年社會住宅', '1,133')}<!--${tr(9, '三重舊案', 999)}-->${tr(2, '浮洲合宜住宅出租單元', 446)}${tr(3, '專案原民住宅(三峽、汐止)', 418)}</table>
<table summary="興建中">${tr(1, '新莊塭仔圳青年社會住宅', 925)}</table><table summary="規劃中">${tr(1, '新泰塭仔圳重劃區', '1180(含塭仔圳一期)')}${tr(2, '新店復興青年社會住宅', '規劃中')}</table>`;
const next = state => `<script>self.__next_f.push([1,${JSON.stringify('1:["$",{"state":' + JSON.stringify(state).slice(0, 9))}])</script><script>self.__next_f.push([1,${JSON.stringify(JSON.stringify(state).slice(9) + '}]')}])</script>`;
const cities = { result: [{ name: '臺北市', house: Array.from({ length: 6 }, (_, i) => ({ PK: `A-108-00${i}`, name: `好室${i}`, district: '萬華區' })) }, { name: '新北市', house: Array.from({ length: 6 }, (_, i) => ({ PK: `F-108-00${i}`, name: `安居"{${i}`, district: '土城區' })) }, ...Array.from({ length: 10 }, (_, i) => ({ name: '其他' + i, house: [] }))] };
const central = (id, general) => next({ cities, housingsComplex: { result: { PK: id, general } } });

test('social homes: stages, undistricted rows and totals', () => {
  const t = parseSocialTaipei(inventory, counts);
  assert.deepEqual(t.map(c => c.area + c.stage + c.units), ['文山區done100', '文山區building50', '大安區planned0', '台北市shared30']);
  assert.throws(() => parseSocialTaipei(inventory, [{ name: '已完工', count: 99 }]), /101 != 99/);
  assert.throws(() => parseSocialTaipei([{ ...inventory[0], status: '停工' }], counts), /unknown status/);
  const n = parseSocialNtpc(ntS); assert.equal(n.published_at, '2026-12-15');
  assert.deepEqual(n.cases.map(c => c.area + c.stage + c.units), ['三重區done1133', '板橋區done446', '新北市done418', '新莊區building925', '新北市planned255', '新店區planned0']);
  assert.throws(() => parseSocialNtpc(ntS.replace('>446<', '>約四百<')), /cannot read/);
  assert.throws(() => parseSocialNtpc(ntS.replace('summary="興建中"', '')), /table 興建中 not found/);
  const list = centralList(next({ cities })); assert.equal(list.length, 12); assert.equal(list[6].name, '安居"{0');
  const stage = g => parseCentralCase(central(list[0].id, { household: 9, ...g }), list[0]).stage;
  assert.deepEqual([stage({ completionDate_actual: '2025-01-01', contractDate_actual: '2020-01-01' }), stage({ contractDate_actual: '2020-01-01' }), stage({})], ['done', 'building', 'planned']);
  assert.throws(() => parseCentralCase(central('A-999-999', {}), list[0]), /no details/);
});

test('import and read back: zeros are real, a newer list replaces states, social keeps the latest month', async () => {
  const db = openD1(); migrate(db); assert.equal((await renewal(db)).complete, false);
  const put = async bs => { for (const b of bs) { const r = await importBatch(db, b); assert.ok(['verified', 'replayed'].includes(r.status) || r.replayed, JSON.stringify(r)); } };
  const build = (m, t) => buildRenewalBatches(m, RENEWAL_SOURCES[m].parse(t), opt), first = build('taipei_renewal_cases', tpR);
  assert.equal(first.length, 26); assert.equal(first.at(-1).source_version, 'through-2026-11-30');
  await put([...first, ...build('taipei_unsafe_cases', tpU), ...build('ntpc_unsafe_cases', ntU)]);
  const read = async () => (await worker.fetch(new Request('https://h/api/v1/renewal'), { HOUSING_DB: db })).json();
  let r = await read(), p = r.plans.renewal['台北市'];
  assert.equal(r.complete, true); assert.equal(p.through, '2026-11-30'); assert.deepEqual([p.years[0], p.years.at(-1)], ['2001', '2026']);
  assert.equal(p.values['大安區'].done[1], 1); assert.equal(p.values['松山區'].done[0], 0); assert.equal(r.plans.renewal['新北市'], undefined); assert.equal(r.plans.unsafe['新北市'].values['板橋區'].all[0], 1);
  const later = build('taipei_renewal_cases', tpR.replace('115.11.30', '115.12.31').replace('2029/1/1', '已完工'));
  assert.deepEqual(later.filter(b => !first.some(f => f.batch_id === b.batch_id)).map(b => b.period), ['2025', '2026']); // other years are replays
  await put(later); r = await read(); p = r.plans.renewal['台北市'];
  assert.equal(p.through, '2026-12-31'); assert.equal(p.values['大安區'].done.at(-2), 1); assert.equal(p.values['大安區'].building.at(-2), 0);
  const s = (period, cases) => buildSocialBatch('taipei_social_homes', cases, { period, source_url: SOCIAL_TAIPEI, fetched_at: at }), t = parseSocialTaipei(inventory, counts);
  await put([s('2026-12', t), s('2027-01', t.slice(1))]); r = await read();
  assert.equal(r.social.taipei.period, '2027-01'); assert.deepEqual(r.social.taipei.areas['文山區'], { done: [0, 0], building: [50, 1], planned: [0, 0], shared: [0, 0] }); assert.deepEqual(r.social.taipei.areas['大安區'].planned, [0, 1]);
});

test('fetch: waits for the site, skips what it already has, files a failure per source', async () => {
  const pdf = { [RENEWAL_SOURCES.taipei_renewal_cases.page]: '<a href="https://www-ws.gov.taipei/r.pdf" title="x">x</a>', [RENEWAL_SOURCES.taipei_unsafe_cases.page]: '<a href="https://www-ws.gov.taipei/faq.pdf">問答</a><a href="https://www-ws.gov.taipei/u.pdf"><span>核准案件一覽表</span></a>',
    [RENEWAL_SOURCES.ntpc_unsafe_cases.page]: '<a href="/Uploads/other.pdf">x</a><div id="新北市危老重建計畫核准案件清冊"><a href="/Uploads/n.pdf">x</a></div>', 'https://www-ws.gov.taipei/r.pdf': tpR, 'https://www-ws.gov.taipei/u.pdf': tpU, 'https://www.uro.ntpc.gov.tw/Uploads/n.pdf': ntU, [RENEWAL_SOURCES.ntpc_renewal_cases.page]: ntR,
    [SOCIAL_TAIPEI]: JSON.stringify(inventory), [SOCIAL_TAIPEI + '/count']: JSON.stringify(counts), [SOCIAL_NTPC]: ntS, [SOCIAL_CENTRAL + 'A']: next({ cities }) };
  for (const h of cities.result.flatMap(c => c.house)) pdf[SOCIAL_CENTRAL + h.PK[0] + '/' + h.PK] = central(h.PK, { household: 10 });
  const web = async u => u in pdf ? new Response(pdf[u]) : new Response('', { status: 404 });
  const go = o => runFetch({ now: new Date('2026-12-22T09:30:00Z'), sources: ['renewal', 'social'], dryRun: true, fetchImpl: web, pdfToText: b => b.toString('utf8'), ...o });
  let r = await go({}); assert.match(r.sources.renewal.notes[0], /略過/); assert.match(r.sources.social.notes[0], /略過/);
  r = await go({ renewal: true, social: true }); assert.equal(r.sources.renewal.built.length, 26 + 10 + 26 + 10); assert.equal(r.sources.social.built.length, 3); assert.equal(r.sources.social.checks + r.sources.renewal.checks, 0, JSON.stringify(r.sources));
  const have = r.sources.renewal.built.filter(b => b.metric === 'taipei_unsafe_cases').at(-1).batch_id;
  const posted = [], api = async (method, path, body) => { if (method === 'POST') { posted.push([path, body]); return { status: 200, body: {} }; } return { status: 200, body: { version: '0.9.0', metrics: [{ metric: 'taipei_renewal_cases', latest_batch: null }, { metric: 'taipei_unsafe_cases', latest_batch: have }, { metric: 'taipei_social_homes', actual_period: '2026-12' }, { metric: 'ntpc_social_homes', actual_period: '2026-12' }, { metric: 'central_social_homes', actual_period: '2026-12' }] } }; };
  r = await go({ api }); assert.equal(r.sources.social.built.length, 0); assert.match(r.sources.social.notes.join(), /已匯入/);
  assert.equal(r.sources.renewal.built.length, 26 + 26 + 10); assert.match(r.sources.renewal.notes[1], /與站上相同/);
  assert.equal((await go({ api, sources: ['social'] })).sources.social.built.length, 3); // asked for by name: stored again
  delete pdf['https://www-ws.gov.taipei/u.pdf']; delete pdf['https://www.uro.ntpc.gov.tw/Uploads/n.pdf'];
  r = await go({ api, dryRun: false, sources: ['renewal'] }); const checks = posted.filter(([p]) => p === '/api/v1/dev/checks').map(([, b]) => b);
  assert.deepEqual(checks.map(c => [c.source_id, c.checks.length, c.checks[0].metric]), [['taipei-cmo', 1, 'taipei_unsafe_cases'], ['ntpc-uro', 1, 'ntpc_unsafe_cases']]); assert.equal(new Set(checks.map(c => c.run_id)).size, 2);
});
