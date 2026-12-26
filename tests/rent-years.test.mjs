// 九縣市各房型月租的歷年走勢（tools/rentkind-years.mjs 與 dist/data/<分區>/rents.json 的 kindYears）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RENT_KINDS } from '../src/registry.js';
import { hsinchuDistricts, kindYears, lvrCities } from '../tools/rentkind-years.mjs';
import { REGIONS, CITY } from '../tools/site.mjs';

const json = f => JSON.parse(readFileSync(new URL('../' + f, import.meta.url), 'utf8')), feed = Object.fromEntries(REGIONS.map(r => [r.key, json(`dist/data/${r.key}/rents.json`)]));
const lease = (i, x = {}) => ({ id: 'L' + i, pub: '1', city: '新竹市', area: '東區', q: '2026Q1', kind: 'two', rent: 20000 + i * 1000, ping: 20, ...x });

test('each period pools the quarter and the three before it, and small cells keep only the count', () => {
  const list = [...Array.from({ length: 11 }, (_, i) => lease(i)), lease(20, { q: '2025Q1', area: '不明' }), lease(3, { pub: '2', rent: 99000 })];
  const { years, latest } = kindYears(list, ['2025Q4', '2026Q1', '2026Q4']), c = years.新竹市;
  assert.deepEqual(c.東區.two, { n: [0, 11, 11], lo: [null, 23000, 23000], mid: [null, 26000, 26000], hi: [null, 28500, 28500] }); // L3 用更正後的金額
  assert.deepEqual(c.新竹市.two.n, [1, 11, 11]); assert.deepEqual([c.新竹市.two.mid[0], c.不明], [null, undefined]); assert.equal(latest.新竹市.東區.two[0], 11);
});
test('Hsinchu City leases get a district from the road name, or stay city-only', () => {
  const roads = { 武陵路: '北區', 中華路: '', 金山街: '東區' }, row = a => `新竹市,租賃房屋,${a},0`;
  const out = hsinchuDistricts(['鄉鎮市區,交易標的,土地位置建物門牌,土地面積', 'x', row('新竹市新竹市武陵路７０巷１號'), row('新竹市中華路一段1號'), row('新竹市關東里5鄰金山街3號'), row('新竹市香山區某路1號'), row('新竹市沒有路')].join('\n'), roads).split('\n').slice(2).map(l => l.split(',')[0]);
  assert.deepEqual(out, ['北區', '不明', '東區', '香山區', '不明']);
  assert.deepEqual(lvrCities().c, ['基隆市', lvrCities().c[1]]); assert.ok(lvrCities().c[1].includes('信義區'));
});
test('published rents by kind: complete, ordered, and the last period equals the one the budget page uses', () => {
  for (const r of REGIONS) {
    const { kindYears: Y, kinds: K, year } = feed[r.key], names = new Set([...json(`web/geo/${r.key}.json`).map(g => g.n), ...r.cities.map(c => CITY[c].name)]);
    assert.deepEqual(Y.periods, year.periods); assert.equal(Y.periods.at(-1), K.period);
    for (const c of r.cities) assert.deepEqual(Object.keys(Y.areas[CITY[c].name]).sort(), [...RENT_KINDS].sort());
    for (const [a, kinds] of Object.entries(Y.areas)) { assert.ok(names.has(a), a);
      for (const [k, c] of Object.entries(kinds)) Y.periods.forEach((_, i) => {
        const [n, ...v] = [c.n[i], c.lo[i], c.mid[i], c.hi[i]];
        assert.ok(n < 10 ? v.every(x => x === null) : v[0] > 0 && v[0] <= v[1] && v[1] <= v[2], `${a} ${k} ${i}`);
      }); }
    for (const [a, kinds] of Object.entries(K.areas)) for (const [k, c] of Object.entries(kinds)) { const y = Y.areas[a][k]; assert.deepEqual([y.n.at(-1), y.mid.at(-1)], [c[0], c[2] ?? null]); }
  }
  assert.deepEqual(feed['taipei-newtaipei'].kindYears.areas.台北市, feed['keelung-taipei-newtaipei'].kindYears.areas.台北市);
});
