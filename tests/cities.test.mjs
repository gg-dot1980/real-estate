// 七個縣市的資料列、抓取用的程式副本，和更新隨版資料的檢查。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OTHERS, REGIONS, Store, districtsOf, nameOf, range, toIndex, toPeriod } from '../tools/city-store.mjs';
import { FEEDS, HOME, loadExtra, loadStores, ownIndex, regionFeeds } from '../tools/city-feeds.mjs';
import { CODES, slotSource } from '../tools/city-slot.mjs';
import { PLAN, behindOf, rowsOf, sinceOf } from '../tools/city-fetch.mjs';
import { centralAreas, parseTainan } from '../tools/city-extra.mjs';
import { bare, compare, like } from '../tools/refresh-data.mjs';
import { hsinchuCases, hsinchuDistricts } from '../tools/rentkind-years.mjs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'), feed = (r, k) => JSON.parse(read(`dist/data/${r}/${k}.json`));

test('the other five regions are exactly what the Taipei files and data/cities make: change those, not dist/data', () => {
  const home = Object.fromEntries(FEEDS.map(k => [k, feed(HOME, k)])), kinds = Object.fromEntries(REGIONS.map(r => { const { kinds, kindYears, kindEst } = feed(r.key, 'rents'); return [r.key, { kinds, kindYears, kindEst }]; }));
  const out = regionFeeds({ home, stores: loadStores(), extra: loadExtra(), kinds });
  for (const r in out) for (const k of FEEDS) assert.ok(JSON.stringify(bare(like(out[r][k], feed(r, k)))) === JSON.stringify(bare(feed(r, k))), `${r}/${k}.json differs: run node tools/refresh-data.mjs --offline`);
});
test('the Taipei fetch code can be pointed at each of the seven cities', () => {
  for (const c of OTHERS) {
    const files = slotSource(c), name = nameOf(c); // slotSource 會在任何一條替換對不上時丟出錯誤
    assert.ok(files['src/registry.js'].includes(`export const TAIPEI_DISTRICTS = ["`) && files['src/registry.js'].includes(name), c);
    assert.ok(files['tools/lvr.mjs'].includes(`'${CODES[c].lvr}_lvr_land_a.csv'`) && !files['tools/lvr.mjs'].includes('a_lvr_land_a.csv\', \'a_'), c);
    for (const f of ['tools/lvr.mjs', 'tools/people.mjs', 'tools/buyers.mjs', 'src/registry.js']) assert.ok(!files[f].includes('台北市') && !files[f].includes('臺北市'), `${c} ${f}`);
  }
});
test('stored rows: periods, replacement of whole periods, and the file format', () => {
  assert.deepEqual(['2026', '2026H2', '2026Q4', '2026-12'].map(p => toPeriod(toIndex(p) + 1, p[4] || '')), ['2027', '2027H1', '2027Q1', '2027-01']);
  assert.deepEqual(range('2025-11', '2026-02'), ['2025-11', '2025-12', '2026-01', '2026-02']);
  const s = new Store('taichung'), row = (area, period, value, sample = null) => ({ area, segment: 'all', period, value, sample });
  s.put('x', [row('中區', '2026-01', 5, 9), row('中區', '2026-03', 7), row('東區', '2026-02', 1)]);
  assert.deepEqual(s.row('x', '中區', 'all', range('2025-12', '2026-03')), [null, 5, null, 7]); assert.deepEqual(s.row('x', '中區', 'all', ['2026-01'], 'n'), [9]); assert.deepEqual(s.span('x'), ['2026-01', '2026-03']);
  s.put('x', [row('中區', '2026-02', 6)], ['2026-02']); // 這一期重抓後沒有東區，舊的東區不能留著
  assert.equal(s.get('x', '東區'), undefined); assert.deepEqual(s.row('x', '中區', 'all', range('2026-01', '2026-03')), [5, 6, 7]);
  assert.throws(() => s.put('x', [row('中區', '2026-04', NaN)])); assert.throws(() => s.put('x', [row('中區', '2026-04', 1)], ['2026-05']));
  for (const c of OTHERS) { const t = Store.load(c), names = new Set([nameOf(c), ...districtsOf(c), '不明']); assert.equal(t.text(), read(`data/cities/${c}.json`), c); for (const k in t.series) assert.ok(names.has(k.split('|')[1]), `${c} ${k}`); }
});
test('every fetched source is stored for all seven cities, as far as the Taipei files go', () => {
  assert.deepEqual(behindOf(), []);
  for (const [s, p] of Object.entries(PLAN)) for (const c of OTHERS) for (const m of p.metrics) assert.ok(Store.load(c).span(m), `${c} has no ${s} ${m}`);
  assert.equal(sinceOf('2026Q3', 8), '2024-10'); assert.equal(sinceOf('2026H1', 2), '2025-07'); assert.equal(sinceOf('2026-11', 1), '2026-11'); assert.equal(sinceOf('2025', 1), '2025-01');
});
test('fetched batches: only the rows of the city, Keelung names, and the undecided cases of Hsinchu City', () => {
  const b = (metric, period, rows) => ({ metric, period, rows });
  assert.deepEqual(rowsOf([b('households', '2026-11', [{ area: '中山區', value: 1 }, { area: '基隆市', value: 2 }, { area: '新北市', value: 3 }, { area: '板橋區', value: 4 }])], 'keelung').households.rows.map(r => [r.area, r.value]), [['基隆中山區', 1], ['基隆市', 2]]);
  const h = rowsOf([b('home_sales', '2026-08', [{ area: '東區', segment: 'new', value: 1 }, { area: '不明', segment: 'new', value: 2 }]), b('home_rentals', '2026Q3', [{ area: '不明', segment: 'market', value: 2 }]), b('ntpc_presale_list_cases', '2026Q3', [{ area: '東區', value: 1 }, { area: '不明', value: 2 }])], 'hsinchu');
  assert.deepEqual([h.home_sales.rows.length, h.home_rentals.rows.length], [2, 0]); assert.deepEqual(h.presale_list_cases.rows.map(r => [r.area, r.value]), [['東區', 1], ['新竹市', 3]]);
  const roads = { 三民路: '東區', 中山路: '' }, sections = { 光華段: '北區' };
  assert.equal(hsinchuDistricts('鄉鎮市區,土地位置建物門牌,編號\nx\n新竹市,新竹市三民路1號,A\n新竹市,新竹市中山路1號,B\n新竹市,新竹市中山路2號,C', roads, '編號,土地位置\nx\nB,光華段12地號', sections).split('\n').slice(2).map(l => l.split(',')[0]).join(), '東區,北區,不明');
  assert.match(hsinchuCases('新竹市,甲,中山路,公司,5,光華段12地號\n續行', roads, sections), /^北區,甲.*\n續行$/);
});
test('our own price index: 2018 is 100, and a city with an official index keeps the official one', () => {
  for (const c of ['keelung', 'taoyuan', 'hsinchu', 'hsinchucounty', 'taichung', 'kaohsiung']) { const { periods, values } = ownIndex(Store.load(c), c), y = values.filter((_, i) => periods[i].startsWith('2018')); assert.ok(Math.abs(y.reduce((a, b) => a + b, 0) / 4 - 100) < .02, c); assert.equal(periods.at(-1), feed(HOME, 'types').periods.at(-1), c); }
  assert.ok(!feed('tainan-kaohsiung', 'index').series.tainan.est);
});
test('comparison of old and new files: new periods, revisions, lost numbers and large changes', () => {
  const old = { periods: ['2026-01', '2026-02'], areas: { 甲: { n: [10, 20] }, 乙: { n: [100, 200] } }, batch_seq: 1 };
  const d = compare('prices', old, { periods: ['2026-02', '2026-03'], areas: { 甲: { n: [21, 5] }, 乙: { n: [null, 7] } }, batch_seq: 9 });
  assert.deepEqual([d.added, d.lost, d.moved, d.revised], [['2026-03'], ['/prices/areas/乙/n/2026-02'], [], 1]); // 2026-01 退出視窗不算不見
  assert.deepEqual(compare('prices', old, { ...old, areas: { ...old.areas, 乙: { n: [100, 20] } } }).moved, [['/prices/areas/乙/n/2026-02', 200, 20]]);
  assert.deepEqual(Object.keys(like({ a: 1, b: { y: 1, x: 2 }, c: 3 }, { c: 0, b: { x: 0, y: 0 } })), ['c', 'b', 'a']);
});
test("the cities' own sources: central social homes and Tainan's monthly tables", () => {
  const a = centralAreas('keelung', [{ area: '中山區', stage: 'done', units: 30 }, { area: '中山區', stage: 'done', units: 0 }]); assert.deepEqual(a['基隆中山區'].done, [30, 2]); assert.deepEqual(a['基隆市'].planned, [0, 0]); assert.throws(() => centralAreas('keelung', [{ area: '板橋區', stage: 'done', units: 1 }]));
  const text = '﻿Seq,年月,行政區,土地件數,土地面積,建物件數,建物面積\n' + districtsOf('tainan').map((d, i) => `${i + 1},11511,${d},1,1.5,${i},2.5`).join('\n');
  assert.equal(parseTainan(text, '2026-11').length, 37); assert.throws(() => parseTainan(text, '2026-10'), /年月/); assert.throws(() => parseTainan(text.replace(/\n37,.*/, ''), '2026-11'), /36 區/);
});
